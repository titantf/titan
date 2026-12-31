// Invites to a live trade (#535): who may ask whom, and what has to be true
// before the invited player sits down.
import { createTrade } from "@hype/contracts/live-trade-rules";
import { LiveTradeModel, ProfileModel } from "@hype/db";
import { Effect } from "effect";

import { fromPromise, tryFromPromise } from "../../lib/effect/promise";
import { runPromise } from "../../lib/effect/runtime";
import { now } from "../../lib/effect/services";
import { blockRefusal } from "../social/block-checks";
import { resolveProfile } from "../social/profiles";

import {
	type Actor,
	type Id,
	marketFail,
	type ObjectId,
	toObjectId,
} from "./common";
import {
	type LiveTradeAccess,
	OPEN_TO_ALL,
	tableKind,
} from "./live-trade-access";
import { isChanged, settleNow, tell } from "./live-trade-checks";
import {
	alreadySeated,
	changeTable,
	isDuplicate,
	saveTable,
	seatOf,
	type TableRow,
} from "./live-trade-store";
import { checkPartnerEffect } from "./trade-partner";
import { tradeTaxPercent } from "./trade-tax";
import { transferAllowedEffect } from "./transfer-guard";

/** An open page reports itself every five minutes: two of those. */
export const ONLINE_MS = 10 * 60_000;
/** Unanswered invites to one player before the sender has to wait. */
const INVITES_MAX = 3;
const INVITES_WINDOW_MS = 10 * 60_000;

/** Who shared a table may ask for another one this long, without the URL. */
const AGAIN_MS = 30 * 60_000;

const PARTNER_RE = /[?&]partner=([^&#\s]+)/i;
const SECRET_RE = /[?&]secret=([^&#\s]+)/i;

/** What the player typed: a trade URL, or a name, SteamID or id. */
const findPartner = Effect.fnUntraced(function* (typed: string, viewerId: Id) {
	const link = PARTNER_RE.exec(typed)?.[1];
	if (link) {
		return yield* checkPartnerEffect(
			link,
			SECRET_RE.exec(typed)?.[1] ?? "",
			viewerId
		);
	}
	const found = yield* fromPromise(() => resolveProfile(typed));
	return found
		? yield* checkPartnerEffect(String(found.userId), "", viewerId)
		: null;
});

/** The two sat at one table a moment ago, whoever had sent that invite. */
const satTogether = (one: ObjectId, other: ObjectId, at: Date) =>
	LiveTradeModel.exists({
		$or: [
			{ bluId: other, redId: one },
			{ bluId: one, redId: other },
		],
		endedAt: { $gte: new Date(at.getTime() - AGAIN_MS) },
		// The first event is the invited player sitting down.
		"state.events.0": { $exists: true },
	});

/** Neither blocked the other, and nobody of the two is banned. */
const mayMeet = Effect.fnUntraced(function* (
	actor: Actor,
	otherId: ObjectId,
	steamId: string | null,
	at: Date
) {
	const blocked = yield* fromPromise(() => blockRefusal(actor.userId, otherId));
	if (blocked) {
		return yield* marketFail(403, "BLOCKED", blocked);
	}
	// No transaction: nothing is written yet, and a refusal has to stay one
	// when the same press is sent again.
	yield* transferAllowedEffect({
		actor,
		givers: [{ steamId, userId: otherId }],
		kind: "trade",
		now: at,
		session: null,
	});
});

/** The invited player may answer: the same rules as for the invite itself. */
export const mayAnswer = Effect.fnUntraced(function* (
	row: TableRow,
	actor: Actor,
	at: Date
) {
	const red = yield* fromPromise(() =>
		ProfileModel.findOne({ userId: row.redId }, { steamId: 1 }).lean<{
			steamId: string;
		}>()
	);
	yield* mayMeet(actor, row.redId, red?.steamId ?? null, at);
});

/**
 * Whoever sits down at a table takes back the invite they sent. A table that
 * both players left gives its seat back too.
 */
export const freeSeat = Effect.fnUntraced(function* (userId: Id, time: Date) {
	yield* fromPromise(() => openTables([toObjectId(userId)], time));
	const own = yield* fromPromise(() =>
		LiveTradeModel.findOne(
			{ open: true, redId: toObjectId(userId), "state.phase": "invited" },
			{ _id: 1 }
		).lean<{ _id: ObjectId }>()
	);
	if (!own) {
		return;
	}
	yield* changeTable(own._id, (row) =>
		Effect.gen(function* () {
			const at = yield* now;
			if (!row.open || row.state.phase !== "invited") {
				return null;
			}
			return {
				state: tell(row.state, { seat: "red", type: "cancel" }, at.getTime()),
				taxPercent: row.taxPercent,
			};
		})
	);
});

/** The open tables these players sit at, after closing what is over. */
const openTables = async (userIds: ObjectId[], at: Date) => {
	const rows = await LiveTradeModel.find({
		open: true,
		seatedIds: { $in: userIds },
	}).lean<TableRow[]>();
	const settledRows = await Promise.all(
		rows.map(async (row) => {
			const next = await settleNow(row, at.getTime());
			return isChanged(row, next) ? ((await saveTable(row, next)) ?? row) : row;
		})
	);
	return settledRows.filter((row) => row.open);
};

/**
 * Invites a player to the table. The answer is the id of the table. A player
 * outside `access` answers like one who does not exist.
 */
export const inviteToTradeEffect = Effect.fn("market.liveTradeInvite")(
	function* (
		actor: Actor,
		typed: string,
		access: LiveTradeAccess = OPEN_TO_ALL
	) {
		const at = yield* now;
		const check = yield* findPartner(typed.trim(), actor.userId);
		const kind = check && tableKind(access, actor.userId, check.partner.userId);
		if (!(check && kind)) {
			return yield* marketFail(
				404,
				"PARTNER_NOT_FOUND",
				"No player found. Check the name, or paste their trade URL."
			);
		}
		const { name } = check.partner;
		if (check.status === "self") {
			return yield* marketFail(400, "SELF", "You cannot trade with yourself.");
		}
		if (check.status === "closed") {
			return yield* marketFail(
				403,
				"OFFERS_CLOSED",
				`${name} does not take trade offers from you.`
			);
		}
		const redId = toObjectId(actor.userId);
		const bluId = toObjectId(check.partner.userId);
		const refused = check.status === "mismatch" || check.status === "private";
		if (refused && !(yield* fromPromise(() => satTogether(redId, bluId, at)))) {
			if (check.status === "private") {
				return yield* marketFail(
					403,
					"PRIVATE_INVENTORY",
					`${name}'s inventory is set to private.`
				);
			}
			return yield* marketFail(
				403,
				"SECRET_MISMATCH",
				`${name} only trades with players who have their trade URL. Ask them for it and invite them with it.`
			);
		}
		yield* mayMeet(actor, bluId, check.partner.steamId || null, at);

		const online = yield* fromPromise(() =>
			ProfileModel.exists({
				lastSeenWebAt: { $gte: new Date(at.getTime() - ONLINE_MS) },
				userId: bluId,
			})
		);
		if (!online) {
			return yield* marketFail(
				409,
				"PLAYER_OFFLINE",
				`${name} is not on Titan right now. Send them a trade offer instead.`
			);
		}
		const tables = yield* fromPromise(() => openTables([redId, bluId], at));
		if (tables.some((row) => row.seatedIds.some((id) => id.equals(redId)))) {
			return yield* alreadySeated;
		}
		if (tables.some((row) => row.state.phase !== "invited")) {
			return yield* marketFail(
				409,
				"PLAYER_BUSY",
				`${name} is at another table right now. Try again in a few minutes.`
			);
		}
		const recent = yield* fromPromise(() =>
			LiveTradeModel.countDocuments({
				bluId,
				createdAt: { $gte: new Date(at.getTime() - INVITES_WINDOW_MS) },
				redId,
				"state.events.0": { $exists: false },
			})
		);
		if (recent >= INVITES_MAX) {
			return yield* marketFail(
				409,
				"INVITED_OFTEN",
				`${name} did not take your last invites. Try again in a few minutes, or send a trade offer.`
			);
		}
		const taxPercent = yield* fromPromise(() => tradeTaxPercent());
		const [table] = yield* tryFromPromise(
			() =>
				LiveTradeModel.create([
					{
						bluId,
						createdAt: at,
						redId,
						seatedIds: [redId],
						seen: { blu: at, red: at },
						state: createTrade(at.getTime()),
						taxPercent,
						...(kind === "test" ? { test: true } : {}),
					},
				]),
			isDuplicate
		).pipe(Effect.catch(() => alreadySeated));
		return String(table?._id);
	}
);

export const inviteToTrade = (
	actor: Actor,
	typed: string,
	access?: LiveTradeAccess
): Promise<string> => runPromise(inviteToTradeEffect(actor, typed, access));

/** The seats, for reads that need both players of a row. */
export const partnerIdOf = (row: TableRow, userId: Id): ObjectId =>
	seatOf(row, userId) === "red" ? row.bluId : row.redId;

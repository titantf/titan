// The end of a live trade (#535): both players confirmed the same table. One
// transaction closes the table, writes the trade as an accepted trade offer
// with the table's own id (RED is its sender, BLU its partner) and swaps what
// is on it (./trade-execute.ts). The history, the item history, the ratings
// and the trade tax then work as for any trade offer. Or nothing happens at
// all, and the players read why.
import { isLive, type TradeState } from "@hype/contracts/live-trade-rules";
import { TradeItemModel, TradeOfferModel } from "@hype/db";
import { InsufficientFunds } from "@hype/db/lib/wallet";
import { Effect } from "effect";

import { fromPromise, tryFromPromise } from "../../lib/effect/promise";
import { transaction } from "../../lib/effect/services";
import { ITEM_BROKEN } from "../inventory/broken";
import { ITEM_STACK } from "../inventory/old-stack";

import {
	type Actor,
	isMarketError,
	loadUserSummariesEffect,
	marketFail,
	type ObjectId,
	type Session,
	toObjectId,
} from "./common";
import { isChanged, settleNow, tell } from "./live-trade-checks";
import { loadLooks, remembered } from "./live-trade-looks";
import {
	changeTable,
	saveTableEffect,
	type TableRow,
} from "./live-trade-store";
import { executeOffer, TradeInvalid } from "./trade-execute";
import { ownedItems } from "./trade-send";
import { tradeTaxPercent } from "./trade-tax";
import type { OfferLean } from "./trade-views";
import { transferAllowedEffect } from "./transfer-guard";

/** An item, a balance or the tax is not what the players confirmed. */
class TableMoved extends Error {
	readonly code: string;

	constructor(code: string) {
		super(code);
		this.code = code;
	}
}

const isVoid = (error: unknown): error is InsufficientFunds | TradeInvalid =>
	error instanceof TradeInvalid || error instanceof InsufficientFunds;

const GONE_CODES = new Set(["ITEM_UNAVAILABLE", ITEM_BROKEN, ITEM_STACK]);

/** The rows of one side, or `TableMoved` when one is not there any more. */
const sideRows = (
	ids: string[],
	ownerId: ObjectId,
	actor: Actor,
	session: Session
) =>
	ownedItems(ids, ownerId, "trade", toObjectId(actor.userId), session).pipe(
		Effect.mapError((error) =>
			isMarketError(error) && GONE_CODES.has(error.code)
				? new TableMoved(error.code)
				: error
		)
	);

/** Accounts whose credits go to the other player. */
export const paying = (
	state: TradeState,
	red: { steamId: string | null; userId: ObjectId },
	blu: { steamId: string | null; userId: ObjectId }
) => [
	...(state.sides.red.credits > 0 ? [red] : []),
	...(state.sides.blu.credits > 0 ? [blu] : []),
];

/** Both players as the bans and the history know them. */
export const loadParties = Effect.fnUntraced(function* (row: TableRow) {
	const people = yield* loadUserSummariesEffect([row.redId, row.bluId]);
	const party = (userId: ObjectId) => ({
		steamId: people.get(String(userId))?.steamId || null,
		userId,
	});
	return { blu: party(row.bluId), red: party(row.redId) };
});

const swap = Effect.fnUntraced(function* (
	row: TableRow,
	done: TradeState,
	actor: Actor,
	session: Session
) {
	const { blu, red } = yield* loadParties(row);
	// First: of two confirms at the same moment only one gets past this line.
	const saved = yield* saveTableEffect(
		row,
		{ looks: row.looks, state: done, taxPercent: row.taxPercent },
		session
	);
	if (!saved) {
		return null;
	}
	const at = new Date(done.endedAt ?? Date.now());
	const other = String(row.redId) === String(actor.userId) ? blu : red;
	yield* transferAllowedEffect({
		actor,
		creditsFrom: paying(done, red, blu),
		givers: [other],
		kind: "trade",
		now: at,
		session,
	});
	const percent = yield* fromPromise(() => tradeTaxPercent(session));
	if (percent !== row.taxPercent) {
		return yield* Effect.fail(new TableMoved("TRADE_TAX_CHANGED"));
	}
	const redItems = yield* sideRows(
		done.sides.red.items,
		row.redId,
		actor,
		session
	);
	const bluItems = yield* sideRows(
		done.sides.blu.items,
		row.bluId,
		actor,
		session
	);
	// Taken off paint, moved kills: the item is not the one they confirmed.
	const ids = [...done.sides.red.items, ...done.sides.blu.items];
	const looks = yield* fromPromise(() => loadLooks(ids, session));
	if (ids.some((id) => remembered(row.looks[id], looks[id]) === null)) {
		return yield* Effect.fail(new TableMoved("ITEM_CHANGED"));
	}
	const [offer] = yield* fromPromise(() =>
		TradeOfferModel.create(
			[
				{
					_id: row._id,
					createdAt: row.createdAt,
					endedAt: at,
					gems: done.sides.red.gems,
					message: "",
					money: done.sides.red.credits,
					partnerGems: done.sides.blu.gems,
					partnerId: row.bluId,
					partnerMoney: done.sides.blu.credits,
					partnerSteamId: blu.steamId ?? undefined,
					senderId: row.redId,
					senderSteamId: red.steamId ?? undefined,
					status: "accepted",
					taxPercent: percent,
					...(row.test ? { test: true } : {}),
				},
			],
			{ session }
		)
	);
	const lines = (items: typeof redItems, owner: typeof red) =>
		items.map((item) => ({
			createdAt: at,
			inventoryItemId: item._id,
			itemId: item.itemId,
			ownerId: owner.userId,
			ownerSteamId: owner.steamId ?? undefined,
			...(item.serial ? { serial: item.serial } : {}),
			tradeId: row._id,
		}));
	const all = [...lines(redItems, red), ...lines(bluItems, blu)];
	if (all.length > 0) {
		yield* fromPromise(() => TradeItemModel.insertMany(all, { session }));
	}
	yield* tryFromPromise(
		() => executeOffer(offer as unknown as OfferLean, session),
		isVoid
	);
	return saved;
});

/**
 * What the players confirmed is not true any more and nothing moved: the
 * table is brought up to date, and both have to look at it again.
 */
const lookAgain = Effect.fnUntraced(function* (row: TableRow, code: string) {
	yield* changeTable(row._id, (fresh) =>
		Effect.gen(function* () {
			const at = Date.now();
			const next = yield* fromPromise(() => settleNow(fresh, at));
			if (isChanged(fresh, next) || !isLive(fresh.state)) {
				return isChanged(fresh, next) ? next : null;
			}
			return {
				...next,
				state: tell(next.state, { type: "terms_changed" }, at),
			};
		})
	);
	return yield* marketFail(
		409,
		"LIVE_TRADE_CHANGED",
		"Something on the table changed, so nothing was traded. Look at both sides again.",
		{ cause: code }
	);
});

/**
 * Swaps what is on the table. `done` is the table after the second Confirm.
 * Null when somebody else changed the table first: read it again.
 */
export const completeTrade = Effect.fn("market.completeLiveTrade")(function* (
	row: TableRow,
	done: TradeState,
	actor: Actor
) {
	return yield* transaction((session) => swap(row, done, actor, session)).pipe(
		// First: to TypeScript a TableMoved is also a TradeInvalid (a plain Error).
		Effect.catchIf(
			(error): error is TableMoved => error instanceof TableMoved,
			(moved) => lookAgain(row, moved.code)
		),
		Effect.catchIf(isVoid, () => lookAgain(row, "TRADE_INVALID"))
	);
});

// Opening a door: the only code of the advent calendar that pays.
//
// What stops a second payout: the claim row `{ year, userId, day }` is unique
// and is inserted in the same transaction as the credits, items and flair.
// A second click, a second tab, a retry or a concurrent request either finds
// the row (and answers "already opened" with what it paid) or loses the
// insert and its whole transaction with it. Day 0 is the streak keepsake and
// is guarded the same way.
//
// What decides whether a door may be opened is read from the server only:
// the UTC day of `now`, the play time buckets the game servers wrote, the
// account's total play time and its bans. Nothing in the request but the door
// number is used.
import { ADVENT_PLAY_SECONDS } from "@hype/contracts/advent-rules";
import { AdventClaimModel, mongoose } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { getActiveBan } from "../core/bans";
import type { CalendarDoc } from "./calendar";
import { currentCalendar } from "./calendar";
import {
	adventBanned,
	adventNotFound,
	adventNotLive,
	adventOver,
	doorMissed,
	doorNotYet,
	needPlay,
	snowNeedPlay,
	snowOrder,
} from "./errors";
import { payParts, settle } from "./pay";
import { playedOn, totalPlaySeconds } from "./playtime";
import type { SnowWindow } from "./rules";
import {
	calendarPhase,
	lastDoor,
	snowStanding,
	snowWindow,
	streakOf,
	utcDayKey,
} from "./rules";
import type { AdventViewerRef, ClaimRow } from "./state";

type ClientSession = mongoose.ClientSession;

export interface OpenOutcome {
	/** True when the door was already open: this call paid nothing. */
	alreadyOpened: boolean;
	claim: ClaimRow;
	/** The streak keepsake claim, when the last door earned it. */
	keepsake: ClaimRow | null;
}

/** The fields every claim row of one opening shares. */
interface ClaimBase {
	steamId: string;
	userId: mongoose.Types.ObjectId;
	utcDay: string;
	year: number;
}

const CLAIM_FIELDS = { day: 1, kind: 1, openedAt: 1, paid: 1, reduced: 1 };

function findClaim(
	cal: CalendarDoc,
	userId: string,
	day: number,
	session?: ClientSession
) {
	return AdventClaimModel.findOne(
		{ day, userId, year: cal.year },
		CLAIM_FIELDS,
		session ? { session } : {}
	).lean<ClaimRow>();
}

/** Which way a door can be opened right now, or the error that says why not. */
function openingKind(
	cal: CalendarDoc,
	door: { date: string; day: number },
	snow: SnowWindow | null,
	now: Date
): "door" | "snowed" {
	const phase = calendarPhase(cal, now);
	if (phase === "upcoming") {
		throw adventNotLive();
	}
	if (phase !== "open") {
		throw adventOver();
	}
	const today = utcDayKey(now);
	if (door.date > today) {
		throw doorNotYet(door.day);
	}
	if (door.date === today) {
		return "door";
	}
	if (snow?.doors.includes(door.day) && today <= snow.lastDate) {
		return "snowed";
	}
	throw doorMissed(door.day);
}

/**
 * The streak keepsake, given with the last door when every door from the
 * player's first through the last was opened on its own day. Runs inside the
 * last door's transaction; the claim row of day 0 makes it once per player.
 */
async function giveKeepsake(
	cal: CalendarDoc,
	viewer: AdventViewerRef,
	ctx: { base: ClaimBase; now: Date; total: number },
	session: ClientSession
): Promise<ClaimRow | null> {
	const reward = cal.streakReward ?? [];
	if (reward.length === 0) {
		return null;
	}
	const rows = await AdventClaimModel.find(
		{ kind: "door", userId: viewer.userId, year: cal.year },
		{ day: 1 },
		{ session }
	).lean<{ day: number }[]>();
	const days = rows.map((r) => r.day);
	if (!streakOf(days, lastDoor(cal)?.day ?? 0).intact) {
		return null;
	}
	const { paid, reduced } = await settle(reward, ctx.total, {
		day: 0,
		year: cal.year,
	});
	const id = new mongoose.Types.ObjectId();
	const claim: ClaimRow = {
		day: 0,
		kind: "keepsake",
		openedAt: ctx.now,
		paid,
		reduced,
	};
	await AdventClaimModel.create([{ ...ctx.base, ...claim, _id: id }], {
		session,
	});
	await payParts(
		viewer,
		paid,
		{ day: 0, id, reason: "advent.keepsake", year: cal.year },
		session
	);
	return claim;
}

/**
 * Open door `day` for `viewer`. Idempotent: a door that is already open
 * answers with what it paid and pays nothing. Throws `AdventError` when the
 * door cannot be opened (not its day, not enough play, banned, missed).
 */
export async function openDoor(
	viewer: AdventViewerRef,
	day: number,
	now = new Date()
): Promise<OpenOutcome> {
	const cal = await currentCalendar(now);
	const door = cal?.doors.find((d) => d.day === day);
	if (!(cal && door)) {
		throw adventNotFound();
	}
	const last = lastDoor(cal)?.day ?? 0;
	const replay = async (claim: ClaimRow): Promise<OpenOutcome> => ({
		alreadyOpened: true,
		claim,
		keepsake: day === last ? await findClaim(cal, viewer.userId, 0) : null,
	});
	const existing = await findClaim(cal, viewer.userId, day);
	if (existing) {
		return await replay(existing);
	}

	const snow = snowWindow(cal);
	const kind = openingKind(cal, door, snow, now);
	if (await getActiveBan(viewer.steamId, now)) {
		throw adventBanned();
	}
	const today = utcDayKey(now);
	const played = await playedOn(
		viewer.steamId,
		kind === "snowed" && snow ? [today, ...snow.days] : [today]
	);
	const playedToday = played.get(today) ?? 0;
	if (kind === "door" && playedToday < ADVENT_PLAY_SECONDS) {
		throw needPlay(playedToday, ADVENT_PLAY_SECONDS);
	}
	const total = await totalPlaySeconds(viewer.steamId);
	const { paid, reduced } = await settle(door.reward, total, {
		day,
		year: cal.year,
	});
	const base: ClaimBase = {
		steamId: viewer.steamId,
		userId: new mongoose.Types.ObjectId(viewer.userId),
		utcDay: today,
		year: cal.year,
	};

	try {
		return await withTransaction(async (session) => {
			const again = await findClaim(cal, viewer.userId, day, session);
			if (again) {
				return await replay(again);
			}
			if (kind === "snowed" && snow) {
				const opened = await AdventClaimModel.countDocuments(
					{ kind: "snowed", userId: viewer.userId, year: cal.year },
					{ session }
				);
				const standing = snowStanding({ opened, played, snow, today });
				if (standing.next !== day) {
					throw standing.allowance > 0
						? snowOrder(standing.next)
						: snowNeedPlay();
				}
			}
			const id = new mongoose.Types.ObjectId();
			const claim: ClaimRow = { day, kind, openedAt: now, paid, reduced };
			await AdventClaimModel.create([{ ...base, ...claim, _id: id }], {
				session,
			});
			await payParts(
				viewer,
				paid,
				{ day, id, reason: "advent.door", year: cal.year },
				session
			);
			const keepsake =
				kind === "door" && day === last
					? await giveKeepsake(cal, viewer, { base, now, total }, session)
					: null;
			return { alreadyOpened: false, claim, keepsake };
		});
	} catch (error) {
		// A concurrent request won the insert: answer with its claim.
		if (isDuplicateKeyError(error)) {
			const row = await findClaim(cal, viewer.userId, day);
			if (row) {
				return await replay(row);
			}
		}
		throw error;
	}
}

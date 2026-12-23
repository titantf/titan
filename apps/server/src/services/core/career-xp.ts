// The one place that raises a player's career XP (`Profile.score`). Game
// events, EXP packs, the collection book and the arcade all end here, so the
// permanent rebirth boost (#675) is applied once, after every other boost, and
// the XP ledger row is always written with it.
//
// Career XP only. Season XP takes the amount without the rebirth boost: the
// caller passes its own amount to `addSeasonXp`.
import { careerMedalReached } from "@hype/contracts/medal-items";
import { rebirthBoost } from "@hype/contracts/rebirth";
import { type mongoose, ProfileModel } from "@hype/db";

import { syncMedalsSoon } from "../medals/sync-soon";
import { shareLevelUp } from "../social/moment-events";
import { calculateLevel } from "./level";
import { SHOWN_LEVEL_FIELDS, shownLevel } from "./shown-level";
import { recordXpEntry, type XpLedgerLine } from "./xp-ledger";

export const MILLI_XP = 1000;

export interface CareerXpInput {
	/** Milli-XP left over from the grant before, already boosted. */
	carryMilli?: number;
	line: XpLedgerLine;
	/** Milli-XP after every other boost. */
	milliXp: number;
	/** Rebirth count when the caller has read it in this transaction. */
	rebirths?: number;
	session: mongoose.ClientSession;
	userId: mongoose.Types.ObjectId | string;
}

export interface CareerXp {
	/** The level people see before and after. */
	from: number;
	level: number;
	progress: number;
	/** Milli-XP below one whole XP. */
	restMilli: number;
	/** Lifetime XP after it. */
	score: number;
	/** Whole XP added, rebirth boost included. */
	xp: number;
}

async function rebirthCount(
	userId: mongoose.Types.ObjectId | string,
	session: mongoose.ClientSession
): Promise<number> {
	const profile = await ProfileModel.findOne(
		{ userId },
		{ "rebirth.count": 1 },
		{ session }
	).lean<{ rebirth?: { count?: number } }>();
	return profile?.rebirth?.count ?? 0;
}

/**
 * The game's `profile.*` hot values after a grant: `level` and
 * `levelProgress` are the level people see (since the last rebirth),
 * `rebirth.lifetimeLevel` the level of all XP ever earned.
 */
export const careerHotValues = (career: CareerXp): [string, number][] => [
	["profile.score", career.score],
	["profile.level", career.level],
	["profile.levelProgress", career.progress],
	["profile.rebirth.lifetimeLevel", calculateLevel(career.score)],
];

/** Whole career XP of a grant and the milli-XP that is left. */
export function careerXpOf(milliXp: number, rebirths: number, carryMilli = 0) {
	const total = Math.floor(milliXp * rebirthBoost(rebirths)) + carryMilli;
	const xp = Math.floor(total / MILLI_XP);
	return { restMilli: total - xp * MILLI_XP, xp };
}

/** Raises the score by the boosted XP. Null when the user has no profile. */
export async function raiseCareerXp(
	input: CareerXpInput
): Promise<CareerXp | null> {
	const { line, session, userId } = input;
	const rebirths = input.rebirths ?? (await rebirthCount(userId, session));
	const { restMilli, xp } = careerXpOf(
		input.milliXp,
		rebirths,
		input.carryMilli
	);
	const after = await ProfileModel.findOneAndUpdate(
		{ userId },
		{ $inc: { score: xp } },
		{ projection: SHOWN_LEVEL_FIELDS, returnDocument: "after", session }
	).lean<{ rebirth?: { spentXp?: number }; score: number }>();
	if (!after) {
		return null;
	}
	await recordXpEntry(userId, xp, after.score, line, session);
	const lifetime = calculateLevel(after.score);
	if (careerMedalReached(calculateLevel(after.score - xp), lifetime)) {
		syncMedalsSoon(userId, session);
	}
	const before = shownLevel({ ...after, score: after.score - xp });
	const now = shownLevel(after);
	await shareLevelUp(
		userId,
		{ from: before.level, rebirths, to: now.level },
		{ session }
	);
	return {
		...now,
		from: before.level,
		restMilli,
		score: after.score,
		xp,
	};
}

// Farm perks (#1754): the sums, apart from the database.
import { FARM_PERK_RULES, type FarmPool } from "@hype/game-contract";

const RULES = FARM_PERK_RULES;

/** Gems for `minutes` of one perk, or of all perks together. */
export const farmPerkCost = (pool: FarmPool, minutes: number): number =>
	minutes * (pool === "all" ? RULES.gemsPerMinuteAll : RULES.gemsPerMinute);

export interface TargetTime {
	/** UTC day of `earnedSeconds`. */
	earnDay: string;
	/** Farm time earned on that day, in seconds. */
	earnedSeconds: number;
	/** Seconds as a target not yet paid. */
	targetSeconds: number;
}

/**
 * Pay the time stood as a target: whole rewards only, `times` as much on a
 * boosted server (#6311), up to the day's cap.
 */
export function targetReward(
	row: TargetTime,
	stood: number,
	day: string,
	times = 1
): TargetTime & { paid: number } {
	const total = row.targetSeconds + stood;
	const before = row.earnDay === day ? row.earnedSeconds : 0;
	const due =
		Math.floor(total / RULES.targetSeconds) * RULES.earnSeconds * times;
	const paid = Math.max(0, Math.min(due, RULES.earnPerDay - before));
	return {
		earnDay: day,
		earnedSeconds: before + paid,
		paid,
		targetSeconds: total % RULES.targetSeconds,
	};
}

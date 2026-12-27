// What is left of the daily XP limit for finished missions (#2943), from the
// day totals the counter caps keep (`GamePlayerState.daily`, ./counters.ts).
// The game shows it, so a mission over the limit is not shown as paid.
import { GamePlayerStateModel } from "@hype/db";
import { catalogue, type DayLimitsSection } from "@hype/game-contract";

/** The counter key the mission limit is counted on. */
export const MISSION_XP_KEY = "xp:missionCompleted";

const DAY_MS = 86_400_000;

/** The section `limits` for the day totals of the UTC day of `now`. */
export function dayLimits(
	totals: Readonly<Record<string, number>>,
	now: Date
): DayLimitsSection {
	const perDay = catalogue.xpReasons.get("missionCompleted")?.capPerDay ?? 0;
	return {
		missionXpLeft: Math.max(
			0,
			Math.floor(perDay - (totals[MISSION_XP_KEY] ?? 0))
		),
		resetsAt: ((Math.floor(now.getTime() / DAY_MS) + 1) * DAY_MS) / 1000,
	};
}

/** Section `limits` of a player. Totals of an earlier day count for nothing. */
export async function loadDayLimits(
	steamId: string,
	now = new Date()
): Promise<DayLimitsSection> {
	const state = await GamePlayerStateModel.findOne(
		{ steamId },
		{ "daily.day": 1, [`daily.totals.${MISSION_XP_KEY}`]: 1 }
	).lean<{
		daily?: { day?: string; totals?: Record<string, number> };
	}>();
	const today = state?.daily?.day === now.toISOString().slice(0, 10);
	return dayLimits(today ? (state?.daily?.totals ?? {}) : {}, now);
}

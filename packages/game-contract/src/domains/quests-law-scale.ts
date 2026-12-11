// quests-law: team mission goal scaling (owner request 2083). One formula for
// both mission modes, used by the plugin (SourcePawn stocks generated into
// include/titan/events/quests-law.inc by gen-sp), by the server's check of
// `missions.complete` and by the player docs (pinned by a docs-parity test).
//
// humans = real players on RED or BLU (no bots, spectators, SourceTV or
// unassigned), clamped to minHumans..maxHumans (factor 0.5 to 2.0 of the
// referenceHumans the pool `points` are tuned for):
//   objective goal = max(1, round(points × humans / referenceHumans))
//   playing-to     = scorePerHuman × humans (the same formula with
//                    base = scorePerHuman × referenceHumans)
// Rounding is half up and computed in integers, so SourcePawn and TypeScript
// agree to the unit: base = q × reference + r gives q × humans +
// round(r × humans / reference).
//
// The goal is set when the mission starts and can only go up: every
// raiseIntervalSeconds the plugin recomputes it with the peak humans seen so
// far, players leaving never lower it.
import { LIMITS } from "../envelope";
import { defineTuning } from "../registry";

export const MISSION_SCALE = {
	/**
	 * Seconds after its start a session counts towards the server's own peak:
	 * a session starts at authorisation, before the player loaded in and picked
	 * a team (the plugin only counts players on RED/BLU).
	 */
	joinSeconds: 120,
	/** Highest humans count the goals follow (factor 2.0). */
	maxHumans: 24,
	/** Lowest humans count the goals follow (factor 0.5). */
	minHumans: 6,
	/** Seconds between two goal raises in the plugin (peak humans so far). */
	raiseIntervalSeconds: 30,
	/** Humans the pool `points` are tuned for: half of a 24-slot server. */
	referenceHumans: 12,
	/** Scoring mode: team score to reach per human (legacy 20 × 0.5). */
	scorePerHuman: 10,
	/**
	 * Sessions the server's own peak may exceed the plugin's humans by without
	 * raising the minimum goal (spectators and players still joining a team):
	 * the presence corroboration slack.
	 */
	sessionSlack: LIMITS.presenceCorroborationSlack,
} as const;

/** The humans count a goal is based on: `humans` clamped to the floor and cap. */
export function missionScaleHumans(humans: number): number {
	const whole = Number.isFinite(humans) ? Math.floor(humans) : 0;
	return Math.min(
		MISSION_SCALE.maxHumans,
		Math.max(MISSION_SCALE.minHumans, whole)
	);
}

/** `base` (tuned for referenceHumans) scaled to `humans`, rounded half up, at least 1. */
export function missionGoal(base: number, humans: number): number {
	const b = Number.isFinite(base) ? Math.max(1, Math.floor(base)) : 1;
	const h = missionScaleHumans(humans);
	const ref = MISSION_SCALE.referenceHumans;
	const whole = Math.floor(b / ref) * h;
	const rest = Math.floor((2 * (b % ref) * h + ref) / (2 * ref));
	return Math.max(1, whole + rest);
}

/** Single-objective goal of a pool entry with `points` for `humans`. */
export const missionObjectiveGoal = (points: number, humans: number): number =>
	missionGoal(points, humans);

/** Scoring mode playing-to score for `humans`. */
export const missionPlayingTo = (humans: number): number =>
	missionGoal(
		MISSION_SCALE.scorePerHuman * MISSION_SCALE.referenceHumans,
		humans
	);

/** Goal factor for `humans` (0.5 to 2.0), for display. */
export const missionGoalFactor = (humans: number): number =>
	missionScaleHumans(humans) / MISSION_SCALE.referenceHumans;

/** The same formula in SourcePawn (integer maths, `/` truncates like floor here). */
const MISSION_SCALE_SP = `
/** Humans a team mission goal is based on: clamped to the floor and the cap. */
stock int TitanMission_ScaleHumans(int humans)
{
	if (humans < TITAN_MISSION_SCALE_MIN_HUMANS)
	{
		return TITAN_MISSION_SCALE_MIN_HUMANS;
	}
	if (humans > TITAN_MISSION_SCALE_MAX_HUMANS)
	{
		return TITAN_MISSION_SCALE_MAX_HUMANS;
	}
	return humans;
}

/** \`base\` (tuned for the reference humans) scaled to \`humans\`, rounded half up, at least 1. */
stock int TitanMission_Goal(int base, int humans)
{
	int b = base < 1 ? 1 : base;
	int h = TitanMission_ScaleHumans(humans);
	int whole = (b / TITAN_MISSION_SCALE_REFERENCE_HUMANS) * h;
	int rest = (2 * (b % TITAN_MISSION_SCALE_REFERENCE_HUMANS) * h + TITAN_MISSION_SCALE_REFERENCE_HUMANS) / (2 * TITAN_MISSION_SCALE_REFERENCE_HUMANS);
	int goal = whole + rest;
	return goal < 1 ? 1 : goal;
}

/** Scoring mode playing-to score for \`humans\`. */
stock int TitanMission_PlayingTo(int humans)
{
	return TitanMission_Goal(TITAN_MISSION_SCALE_SCORE_PER_HUMAN * TITAN_MISSION_SCALE_REFERENCE_HUMANS, humans);
}
`;

export const missionScaleTuning = defineTuning({
	description:
		"Team mission goals scale with the humans on RED/BLU (clamped to `minHumans`..`maxHumans`, factor 0.5 to 2.0 of `referenceHumans`): objective goal = max(1, round(points × humans / referenceHumans)), playing-to = scorePerHuman × humans, rounded half up in integers. Set at the start, raised every `raiseIntervalSeconds` from the peak humans, never lowered. `missions.complete` is checked against the larger of the reported peak and the server's own session peak minus `sessionSlack` (a session counts `joinSeconds` after its start, up to `raiseIntervalSeconds` before completion).",
	domain: "quests-law",
	name: "MISSION_SCALE",
	sourcepawn: MISSION_SCALE_SP,
	values: MISSION_SCALE,
});

import type {
	MissionTimeMission,
	MissionTimePlayer,
	MissionTimeRow,
} from "@hype/contracts/mission-times";
import type { Route } from "next";

import { formatRaceTime } from "./format";

/** The MvM mission times page (#1443). */
export const MISSION_TIMES_PATH = "/leaderboards/missions";

/**
 * The link of a mission's board. Without a difficulty the API picks it:
 * normal, or x1000 on a mission with x1000 times only.
 */
export const missionTimesHref = (id: string, x1000?: boolean): Route => {
	const query = new URLSearchParams({ mission: id });
	if (x1000 !== undefined) {
		query.set("x1000", x1000 ? "1" : "0");
	}
	return `${MISSION_TIMES_PATH}?${query}` as Route;
};

/** A run's time in whole seconds: "04:12", "01:04:12". */
export const missionTime = (seconds: number): string =>
	formatRaceTime(seconds, 0);

/**
 * A mission in the picker: its name with the best time of the board it opens,
 * when it has one. `x1000` is the difficulty being looked at.
 */
export function missionLabel(
	{ bestSeconds, name, x1000BestSeconds }: MissionTimeMission,
	x1000: boolean
): string {
	if (x1000BestSeconds !== null && (x1000 || bestSeconds === null)) {
		return `${name} (x1000, ${missionTime(x1000BestSeconds)})`;
	}
	return bestSeconds === null ? name : `${name} (${missionTime(bestSeconds)})`;
}

/** "Joined midway, 7 of 10 waves"; `null` for a player of the whole run. */
export function joinedMidway(
	{ wavesPlayed }: MissionTimePlayer,
	{ waves }: MissionTimeRow
): string | null {
	return wavesPlayed !== undefined && waves !== undefined && wavesPlayed < waves
		? `Joined midway, ${wavesPlayed} of ${waves} waves`
		: null;
}

/** Which extra columns a board has: only what its runs were saved with. */
export const runColumns = (rows: readonly MissionTimeRow[]) => ({
	creditGrade: rows.some((row) => row.creditGrade !== undefined),
	stars: rows.some((row) => row.stars !== undefined),
});

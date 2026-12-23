// Wire shapes of the MvM mission times board (#1443):
// GET /api/stats/leaderboards/missions.
import type { PlayerRef } from "./stats";

/** A player of a finished run. */
export interface MissionTimePlayer {
	/** `null` for a SteamID with no site profile. */
	player: PlayerRef | null;
	steamId: string;
	/** Waves of the run they played; fewer than `waves` means they joined midway. */
	wavesPlayed?: number;
}

/** One finished run: a team's best time on the mission. */
export interface MissionTimeRow {
	/** ISO time the mission was finished. */
	completedAt: string;
	/** The run's credit grade; absent when the run was saved without one. */
	creditGrade?: string;
	/** The team at the finish. */
	players: MissionTimePlayer[];
	rank: number;
	/** First wave start to the end of the mission, breaks and retries included. */
	seconds: number;
	/** The run's stars; absent when the run was saved without them. */
	stars?: number;
	/** Waves the mission has; absent when the run was saved without them. */
	waves?: number;
}

/** A mission of the picker. */
export interface MissionTimeMission {
	/** The fastest ranked time at normal difficulty, `null` without one. */
	bestSeconds: number | null;
	id: string;
	name: string;
	/** The fastest ranked time at x1000, `null` when nobody finished it there. */
	x1000BestSeconds: number | null;
}

/** GET /api/stats/leaderboards/missions: the fastest 25 teams on a mission. */
export interface MissionTimesBoard {
	items: MissionTimeRow[];
	/** The mission shown. */
	mission: MissionTimeMission;
	/** Every mission with a board, in play order. */
	missions: MissionTimeMission[];
	/** The board shown is the one of x1000 runs, a difficulty of its own. */
	x1000: boolean;
}

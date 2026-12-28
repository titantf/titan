// Wire shapes of the finished MvM runs (#1893):
// GET /api/stats/leaderboards/missions/runs (the newest first, to search) and
// GET /api/stats/leaderboards/missions/runs/:id (one with all its waves).
// What was not recorded is absent, never a zero.
import type {
	MissionAfk,
	MissionInvalid,
	MissionPlayedOn,
	MissionTimePlayer,
} from "./mission-times";
import type { MissionTier } from "./staff-map-pools";

/** TF2's classes in the order the game servers number them, from 1. */
export const MISSION_CLASSES = [
	"scout",
	"soldier",
	"pyro",
	"demoman",
	"heavy",
	"engineer",
	"medic",
	"sniper",
	"spy",
] as const;
export type MissionClass = (typeof MISSION_CLASSES)[number];

export const missionClassCode = (name: MissionClass): number =>
	MISSION_CLASSES.indexOf(name) + 1;

/** How a run was played: x1000 or not, with the extended upgrades or not. */
export const MISSION_RUN_MODES = {
	extended: "Extended upgrades",
	normal: "Normal",
	x1000: "x1000",
	"x1000-extended": "x1000, extended upgrades",
} as const;
export type MissionRunMode = keyof typeof MISSION_RUN_MODES;

export const missionRunMode = (
	x1000: boolean,
	extended: boolean
): MissionRunMode => {
	if (x1000) {
		return extended ? "x1000-extended" : "x1000";
	}
	return extended ? "extended" : "normal";
};

/**
 * Why a run has no rank, as the pages say it. The words before it are the ones
 * the game servers send (`MVM_UNRANKED_REASONS`).
 */
export const MISSION_UNRANKED_REASONS = {
	admin: "Staff helped",
	afk: "Everyone was AFK",
	cash: "Cash set by command",
	cheats: "Cheats were on",
	late: "Started after wave 1",
	settings: "Changed settings",
	skipped: "Waves skipped",
} as const;
export type MissionUnrankedReason = keyof typeof MISSION_UNRANKED_REASONS;

/**
 * `ranked`: on the boards. `unranked`: against the rules of the boards.
 * `invalid`: does not count at all. `older`: from before the rules; its time is
 * the whole run, breaks and lost tries included.
 */
export const MISSION_RUN_STATUSES = [
	"ranked",
	"unranked",
	"invalid",
	"older",
] as const;
export type MissionRunStatus = (typeof MISSION_RUN_STATUSES)[number];

/** What a player did, in the order the pages show it. */
export const MISSION_RUN_STATS = {
	damage: "Damage",
	kills: "Kills",
	assists: "Assists",
	tankDamage: "Tank damage",
	healing: "Healing",
	cash: "Money",
	deaths: "Deaths",
} as const;
export type MissionRunStat = keyof typeof MISSION_RUN_STATS;
export const MISSION_RUN_STAT_KEYS = Object.keys(
	MISSION_RUN_STATS
) as MissionRunStat[];
export type MissionStats = Partial<Record<MissionRunStat, number>>;

/** Orders of the finished runs; `fastest` is for the runs of one mission. */
export const MISSION_RUN_SORTS = ["newest", "fastest", "stars"] as const;
export type MissionRunSort = (typeof MISSION_RUN_SORTS)[number];

/** The game server of a run. */
export interface MissionRunServer {
	/** Of its page `/servers/<id>`; `null` for a server that has none any more. */
	id: string | null;
	/** "[HK] x1000". */
	name: string;
}

/** The mission of a run. */
export interface MissionRunMission {
	/** Its popfile name, lower case, as `mission` of the boards. */
	id: string;
	map: string;
	name: string;
	tier: MissionTier;
}

/** A finished run in the list. */
export interface MissionRunItem extends MissionPlayedOn {
	/** ISO time the mission was finished. */
	completedAt: string;
	creditGrade?: string;
	/** `seconds` is known to the millisecond. */
	exact?: true;
	/** The run's own id, of its page. */
	id: string;
	invalid?: MissionInvalid;
	mission: MissionRunMission;
	mode: MissionRunMode;
	/**
	 * In a list of one player: their fastest ranked run of its mission and mode.
	 */
	personalBest?: true;
	/** The team at the finish. */
	players: MissionTimePlayer[];
	/**
	 * Its place on the board of its mission and mode, 1 for the record. Only the
	 * best ranked run of a team has one. Absent in a list of one player when the
	 * run does not count for them.
	 */
	rank?: number;
	/**
	 * In a list of one player: what the run gave them on top of its rating, as
	 * `rewards` of {@link MissionRunPlayer}.
	 */
	rewards?: string[];
	/** The won waves added up; `null` when the time was not saved. */
	seconds: number | null;
	/** Absent when nobody knows it: older runs were saved without. */
	server?: MissionRunServer;
	stars?: number;
	status: MissionRunStatus;
	teamSize: number;
	/** On an unranked run, when it was saved. */
	unranked?: MissionUnrankedReason;
	/** Waves the mission has. */
	waves?: number;
}

/**
 * GET /api/stats/leaderboards/missions/runs, and of one player
 * GET /api/social/profiles/:steamId/missions/runs.
 */
export interface MissionRunList {
	items: MissionRunItem[];
	/** Every map with a finished run, or of the player asked for, to pick. */
	maps: string[];
	/** The missions with one on the picked map, to pick; empty without a map. */
	missions: { id: string; name: string }[];
	page: number;
	pages: number;
	/** Every server with a finished run, to pick. */
	servers: { id: string; name: string }[];
	/** Team sizes with a finished run, to pick. */
	teams: number[];
	total: number;
}

/** What a player's finished runs come to; runs that do not count are left out. */
export interface PlayerRunsSummary {
	/** Their best place on any board; `null` without one. */
	bestRank: number | null;
	/** Different missions finished. */
	missions: number;
	/** Boards their team is first on. */
	records: number;
	/** Finished runs. */
	runs: number;
	/** The most stars of each mission and mode, added up. */
	stars: number;
}

/** A player of an opened run, with all their waves added up. */
export interface MissionRunPlayer extends MissionTimePlayer {
	/** They were there at the finish; else they left before it. */
	finished: boolean;
	/** What the run gave them on top of its rating, "New PR, 12.4 s faster: +500 XP". */
	rewards?: string[];
	/** Won waves and lost tries together. */
	stats: MissionStats;
}

/** A player in one wave. */
export interface MissionTryPlayer {
	/** Absent when they were never away, or nobody counted it. */
	afk?: MissionAfk;
	classes?: MissionClass[];
	stats: MissionStats;
	steamId: string;
}

/** One try of a wave. */
export interface MissionRunTry {
	exact?: true;
	/** ISO time it ended. */
	playedAt: string;
	players: MissionTryPlayer[];
	seconds: number;
	stars?: number;
	wave: number;
	won: boolean;
}

/** GET /api/stats/leaderboards/missions/runs/:id. */
export interface MissionRunDetail
	extends Omit<MissionRunItem, "players" | "rewards"> {
	/** Tries of a wave the team lost. */
	lostTries: number;
	/** The team at the finish first, the most damage first. */
	players: MissionRunPlayer[];
	/** The stats this run was saved with. */
	stats: MissionRunStat[];
	/** Every try of every wave, in the order they were played. */
	tries: MissionRunTry[];
}

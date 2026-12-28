// Wire shapes of the MvM records (#1443):
// GET /api/stats/leaderboards/missions (the missions) and
// GET /api/stats/leaderboards/missions/board (the runs of one).
import type { BalanceListId } from "./balance/lists";
import type { MissionClass, PlayerRunsSummary } from "./mission-runs";
import type { MissionTier } from "./staff-map-pools";
import type { PlayerRef } from "./stats";

/** How long a player was away in a run or a wave (#1985). */
export interface MissionAfk {
	/** False: away for too much of it, so it does not count for them. */
	counts: boolean;
	/** The seconds they were alive in the fight; `seconds` is a part of them. */
	of: number;
	seconds: number;
	/** Of a run: its won waves that do not count for them; absent without any. */
	waves?: number;
}

/** A player of a finished run or a won wave. */
export interface MissionTimePlayer {
	/** Absent when they were never away, or nobody counted it. */
	afk?: MissionAfk;
	/** The classes they had in the run (#1893); absent when nobody knows. */
	classes?: MissionClass[];
	/** `null` for a SteamID with no site profile. */
	player: PlayerRef | null;
	steamId: string;
	/**
	 * Waves of the run that count for them; with `afk.waves` fewer than `waves`
	 * means they joined midway.
	 */
	wavesPlayed?: number;
}

/**
 * Why a run is invalid (#1831), as the pages say it. The words before it are
 * the ones the game servers send (`MVM_INVALID_REASONS`).
 */
export const MISSION_INVALID_REASONS = {
	cash: "Cash set by command",
	cheats: "Cheats were on",
	command: "Admin command",
	god: "God mode",
	noclip: "Noclip",
	respawn: "Respawn by command",
	skipped: "Waves skipped",
	spawned: "Spawned by command",
	speed: "Game speed changed",
	staff: "Marked by staff",
	teleport: "Teleport",
} as const;
export type MissionInvalidReason = keyof typeof MISSION_INVALID_REASONS;

/** The first thing that made a run invalid. */
export interface MissionInvalid {
	reason: MissionInvalidReason;
	/** The wave it happened in, 0 before the first; absent when nobody knows. */
	wave?: number;
}

/**
 * Whether `seconds` is known to the millisecond (#1832). Absent on times from
 * before that, which were saved in whole seconds.
 */
interface ExactTime {
	exact?: true;
}

/** A weapon list and its version (#1845); 0 is the config file of the server. */
export interface MissionListVersion {
	list: BalanceListId;
	version: number;
}

/** What a run was played on, as its server loaded it. */
export interface MissionRunVersions {
	/** None on the game's own weapons; one twice: it changed in the middle. */
	lists: MissionListVersion[];
	/** Fingerprint of the mission file: an edited mission has another one. */
	mission?: string;
	/** Version of the server's Titan files, "3.2.2.793". */
	server?: string;
}

/** The mods and the versions of a run. */
export interface MissionPlayedOn {
	/** Run modifiers that were on; absent without any. */
	mods?: string[];
	/** Absent when nobody knows: older plugins did not say. */
	versions?: MissionRunVersions;
}

/** Runs whose versions nobody knows, as a choice of a board. */
export const UNKNOWN_VERSION = "unknown";

/** A version that has ranked runs on a mission, to pick on its board. */
export interface MissionVersionChoice extends MissionListVersion {
	runs: number;
	/** ISO time the version was saved; of the config file its first run here. */
	startedAt: string;
}

/** "x1000:2", as an address and the rows have it. */
export const versionKey = ({ list, version }: MissionListVersion): string =>
	`${list}:${version}`;

/** A won wave of one run. */
export interface MissionRunWave extends ExactTime {
	/** Wave start to wave end, of the try that won it. */
	seconds: number;
	/** Absent when the wave was saved without them. */
	stars?: number;
	wave: number;
}

/** One finished run: a team's best time on the mission. */
export interface MissionTimeRow extends ExactTime, MissionPlayedOn {
	/** ISO time the mission was finished. */
	completedAt: string;
	/** The run's credit grade; absent when the run was saved without one. */
	creditGrade?: string;
	/** The run's own id. */
	id: string;
	/** Tries of a wave the team lost. They are not in the time. */
	lostTries: number;
	/** The team at the finish. */
	players: MissionTimePlayer[];
	rank: number;
	/** The won waves added up: no breaks, no lost tries. */
	seconds: number;
	/** The run's stars; absent when the run was saved without them. */
	stars?: number;
	/** Players of the run: what `team` picks. */
	teamSize: number;
	/** Waves the mission has; absent when the run was saved without them. */
	waves?: number;
	/** Each won wave of the run, in order. */
	waveTimes: MissionRunWave[];
}

/** A run that does not count, so it has no rank. */
export interface MissionInvalidRun extends Omit<MissionTimeRow, "rank"> {
	invalid: MissionInvalid;
}

/**
 * A run from before the ranked rules, or one whose waves were not all saved.
 * `seconds` is the whole run, breaks and lost tries included, so it has no rank.
 */
export type MissionOlderRun = Pick<
	MissionTimeRow,
	"completedAt" | "id" | "players" | "seconds" | "teamSize"
>;

/** The best ranked time of one wave of a mission. */
export interface MissionWaveBest extends MissionRunWave {
	/** ISO time the wave was won. */
	completedAt: string;
	players: MissionTimePlayer[];
	teamSize: number;
}

/** A mission with records, or one that waits for its first. */
export interface MissionTimeMission {
	/** The fastest ranked time at normal difficulty, `null` without one. */
	bestSeconds: number | null;
	/** The best times below that are known to the millisecond. */
	exact: MissionTimeGroup["best"][];
	/** The same with the extended upgrades. */
	extendedBestSeconds: number | null;
	/** The same at x1000 with the extended upgrades. */
	extendedX1000BestSeconds: number | null;
	/** Its popfile name, lower case: `mvm_coaltown_advanced`. */
	id: string;
	/** Map name, lower case. */
	map: string;
	name: string;
	/** Ranked runs, all groups together. */
	runs: number;
	/** The most stars of a ranked run; absent when none was saved with them. */
	stars?: MissionBestStars;
	tier: MissionTier;
	/** The mission is too short for rewards (#1993); absent for any other. */
	tooShort?: boolean;
	/** No server plays it any more, only its records are left; absent for any other. */
	unused?: boolean;
	/** `null` when nobody knows it yet. */
	waves: number | null;
	/** The fastest ranked time at x1000, `null` when nobody finished it there. */
	x1000BestSeconds: number | null;
}

/** Runs that are compared with each other: each group has its own board. */
export const MISSION_TIME_GROUPS = [
	{ best: "bestSeconds", extended: false, label: "Normal", x1000: false },
	{ best: "x1000BestSeconds", extended: false, label: "x1000", x1000: true },
	{
		best: "extendedBestSeconds",
		extended: true,
		label: "Extended upgrades",
		x1000: false,
	},
	{
		best: "extendedX1000BestSeconds",
		extended: true,
		label: "x1000, extended upgrades",
		x1000: true,
	},
] as const;

export type MissionTimeGroup = (typeof MISSION_TIME_GROUPS)[number];

/** The best time of each group. */
export type MissionBestTimes = Pick<
	MissionTimeMission,
	MissionTimeGroup["best"]
>;

/** The most stars in each group; a group without a run with stars is absent. */
export type MissionBestStars = Partial<
	Record<MissionTimeGroup["best"], number>
>;

/** The group of a run or a board. */
export const missionTimeGroup = (
	x1000 = false,
	extended = false
): MissionTimeGroup =>
	MISSION_TIME_GROUPS.find(
		(group) => group.x1000 === x1000 && group.extended === extended
	) ?? MISSION_TIME_GROUPS[0];

/** The group a mission's page opens with: the first one with a time. */
export const openingGroup = (mission: MissionBestTimes): MissionTimeGroup =>
	MISSION_TIME_GROUPS.find(({ best }) => typeof mission[best] === "number") ??
	MISSION_TIME_GROUPS[0];

/**
 * Whether a mission needs its 5 stars for the chest of the whole map: one on
 * our lists that pays rewards and that somebody can still play.
 */
export const countsForMapChest = ({
	tier,
	tooShort,
	unused,
}: Pick<MissionTimeMission, "tier" | "tooShort" | "unused">): boolean =>
	tier !== "other" && !(tooShort || unused);

/** A map with missions. */
export interface MissionTimeMap {
	map: string;
	missions: number;
	/** Of them, the missions with a ranked time. */
	timed: number;
}

/** GET /api/stats/leaderboards/missions. */
export interface MissionTimesList {
	/** The map's missions; without a map every mission with a ranked time. */
	items: MissionTimeMission[];
	map: string | null;
	/** Every map with missions, the ones with times first. */
	maps: MissionTimeMap[];
}

/** A season to pick. */
export interface MissionTimeSeason {
	name: string;
	number: number;
}

/** GET /api/stats/leaderboards/missions/board: the fastest 25 teams. */
export interface MissionTimesBoard {
	/** The board shown is the one of runs with the extended upgrades. */
	extended: boolean;
	/** The newest 25 invalid runs at the same choices, when they are asked for. */
	invalid?: MissionInvalidRun[];
	items: MissionTimeRow[];
	mission: MissionTimeMission;
	/** Every mission of the same map. */
	missions: MissionTimeMission[];
	/** Runs without a rank, the fastest 25 teams, at the same choices. */
	older: MissionOlderRun[];
	/** The season shown, `null` for all time. */
	season: number | null;
	/** Every season to pick, newest first. */
	seasons: MissionTimeSeason[];
	/** The team size shown, `null` for any. */
	team: number | null;
	/** Team sizes with ranked runs in this group. */
	teams: number[];
	/** Ranked runs of this group whose versions nobody knows. */
	unknownVersions: number;
	/** The version shown: "x1000:2" or "unknown"; `null` for all versions. */
	version: string | null;
	/** The versions with ranked runs in this group, newest first. */
	versions: MissionVersionChoice[];
	/** The best time of each wave, at the same choices. */
	waves: MissionWaveBest[];
	/** The board shown is the one of x1000 runs, a difficulty of its own. */
	x1000: boolean;
}

/** A player's best ranked time on a mission, in one group. */
export interface PlayerMissionTime extends ExactTime, MissionPlayedOn {
	/** ISO time the mission was finished. */
	completedAt: string;
	/** Played with the extended upgrades. */
	extended: boolean;
	/** The mission's popfile name, lower case. */
	id: string;
	map: string;
	name: string;
	/** Nobody was faster in this group. */
	record: boolean;
	seconds: number;
	/** Absent when the run was saved without them. */
	stars?: number;
	teamSize?: number;
	x1000: boolean;
}

/** One of a player's runs that do not count. */
export interface PlayerInvalidRun
	extends Omit<PlayerMissionTime, "record" | "stars"> {
	invalid: MissionInvalid;
	/** The run's own id; `id` is the mission's. */
	runId: string;
}

/** GET /api/social/profiles/:steamId/missions: records first, then newest. */
export interface PlayerMissionTimes {
	/** Their newest 12 invalid runs. */
	invalid: PlayerInvalidRun[];
	/** The first 12. */
	items: PlayerMissionTime[];
	/** All their finished runs added up, for the Runs tab (#1983). */
	runs: PlayerRunsSummary;
	/** Missions with a time, each group on its own. */
	total: number;
}

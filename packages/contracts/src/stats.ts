// Shared response shapes of the stats package (/api/stats/*): leaderboards,
// statistics dashboard, world map and the legacy Novus MvM pages. The server
// services type their results with these, and web/native import them from here.
import type { HeadLook } from "./bounty-head";
import type { FlairLoadout } from "./flair-catalog";
import type { NameTags } from "./name-tags";
import type { ContributorMark } from "./player-marks";
import type { PlayerRegion } from "./player-regions";
import type { TitleRef } from "./titles-catalog";

export interface PlayerRef {
	avatar: string;
	/** True while it is this player's birthday in their own time zone. */
	birthday?: boolean;
	/** The Contributor mark (#766); null or absent for everyone else. */
	contributor?: ContributorMark | null;
	/** The player's faction tag chip; null or absent when in no faction. */
	faction?: { color: string; name: string; tag: string } | null;
	/** Equipped flair ids (`null` when nothing is worn). */
	flair?: FlairLoadout | null;
	/** The player's guild tag chip; null or absent when in no guild. */
	guild?: {
		color: string;
		emblem?: string;
		name: string;
		tag: string;
	} | null;
	name: string;
	nameColor: string;
	steamId: string;
	/** Name tags of their active loadout preset, absent when none is worn. */
	tags?: NameTags | null;
	/** The title they hold right now (titles-catalog), absent without one. */
	title?: TitleRef | null;
}

/** The best player of a country or region (by XP). */
export interface StandingTopPlayer {
	player: PlayerRef;
	score: number;
}

export interface OverallRow {
	assists: number;
	battlepassKillingCamp: number;
	battlepassTourOfDestruction: number;
	/** Contracts completed: finished contract runs plus the legacy quests (#1331). */
	contractsCompleted: number;
	country: { code: string | null; name: string };
	credits: number;
	deaths: number;
	gems: number;
	/**
	 * Region and country boards only: the player's place on the Global board,
	 * `null` beyond `GLOBAL_RANK_CAP` (stats-regions). Absent on the Global
	 * board, where `rank` is that place.
	 */
	globalRank?: number | null;
	kdr: number;
	kills: number;
	level: number;
	player: PlayerRef;
	/** Deprecated (#1331): the legacy quests alone; show contractsCompleted. */
	questsCompleted: number;
	rank: number;
	/** Rebirths so far, for the badge window (#1916). Absent without one. */
	rebirths?: number;
	roundsWon: number;
	score: number;
}

export interface ActivityRow {
	commentLiked: number;
	commentLikes: number;
	comments: number;
	forumCommentLiked: number;
	forumCommentLikes: number;
	forumComments: number;
	forumThreadReactions: number;
	player: PlayerRef;
	postLiked: number;
	postLikes: number;
	posts: number;
	rank: number;
	score: number;
	subscribed: number;
	threads: number;
	threadsReacted: number;
	threadsSubscribed: number;
}

export interface CasinoRow {
	coinflipLosses: number | null;
	coinflipWins: number | null;
	jackpotWins: number | null;
	lotteriesWon: number | null;
	player: PlayerRef;
	rank: number;
	safesOpened: number | null;
	/** All arcade wins added up; the board ranks by it. */
	wins: number;
}

/** A player with open bounties on them (the in-game `!bounty` list). */
export interface BountyTargetRow {
	/** Open bounties on them. */
	bounties: number;
	/** ISO time of the newest open bounty. */
	lastPlacedAt: string;
	/**
	 * Their head in the class and cosmetics they last wore on a server (#52):
	 * the bare class head when they keep their look to themselves, null when no
	 * server has seen them yet.
	 */
	look: HeadLook | null;
	player: PlayerRef;
	rank: number;
	/** Credits (cents) their killer collects. */
	totalCents: number;
}

/** A player by the bounty credits they collected. */
export interface BountyHunterRow {
	/** Bounties collected (several can pay out on one kill). */
	bounties: number;
	collectedCents: number;
	/** Heads taken (#52): the kills since heads are kept. */
	heads: number;
	/** Kills that paid a bounty. */
	kills: number;
	player: PlayerRef;
	rank: number;
}

/** One kill that collected every open bounty on the victim. */
export interface BountyClaimRow {
	bounties: number;
	cents: number;
	/** ISO time of the kill. */
	claimedAt: string;
	/** The head the hunter took (#52); null for a claim without one. */
	head: HeadLook | null;
	hunter: PlayerRef;
	target: PlayerRef;
}

/** `GET /api/stats/leaderboards/bounties`. */
export interface BountyBoard {
	hunters: BountyHunterRow[];
	recent: BountyClaimRow[];
	totals: {
		claimedBounties: number;
		claimedCents: number;
		hunters: number;
		openBounties: number;
		openCents: number;
		targets: number;
	};
	wanted: BountyTargetRow[];
}

export interface CountryRow {
	assists: number;
	/** Total XP divided by players, rounded. */
	averageScore: number;
	battlepassKillingCamp: number;
	code: string | null;
	/** Contracts completed: finished contract runs plus the legacy quests (#1331). */
	contractsCompleted: number;
	credits: number;
	deaths: number;
	gems: number;
	kdr: number;
	kills: number;
	level: number;
	name: string;
	players: number;
	/** Deprecated (#1331): the legacy quests alone; show contractsCompleted. */
	questsCompleted: number;
	rank: number;
	/** Region of the country (player-regions); `null` without a known code. */
	region: PlayerRegion | null;
	roundsWon: number;
	score: number;
	topPlayer: StandingTopPlayer | null;
}

export interface DodgeballRow {
	player: PlayerRef;
	rank: number;
	s1: { skillRating: number; topSpeed: number };
	s2: { seasonHigh: number; skillRating: number; topSpeed: number };
}

export interface WorldMapData {
	allTime: { countries: Record<string, number>; total: number };
	last24h: { countries: Record<string, number>; total: number };
	markerSource: "heartbeat" | "legacy";
	markers: {
		id: string;
		latLng: [number, number];
		name: string;
		servers: number;
	}[];
}

export interface SeriesPoint {
	key: string;
	label: string;
	values: Record<string, number>;
}

/** `null` = the source could not be read (the UI shows “—”). */
export type Metric = number | null;
export type WindowCounts = Record<"24h" | "1w" | "1M" | "1y", Metric>;

export interface ServerUsageRow {
	ip: string;
	playtimeHours: number;
	server: string;
	sessions: number;
}

export interface ServerSessionWindow {
	avgSeconds: number;
	seconds: number;
	sessions: number;
}

export interface ServerSessionRow {
	country: string;
	gamemode: string;
	ip: string;
	live: boolean;
	name: string;
	windows: Record<"24h" | "1w" | "1M" | "1y" | "all", ServerSessionWindow>;
}

/** Series per range ("24h", "1w", ...) and bucket ("byHour", "byDay", "byWeekday"). */
export type RangeSeries = Record<string, Record<string, SeriesPoint[]>>;

/**
 * Every section is computed from its source on each snapshot; a source with
 * no rows yet gives empty series and tables, never a missing section.
 */
export interface StatisticsData {
	/** In-game chat messages. */
	chat: RangeSeries;
	/** Game sessions (server connects) and playtime (disconnects). */
	games: RangeSeries;
	overview: {
		activity: Record<"posts" | "comments" | "likes" | "subscribed", Metric>;
		events: Record<
			| "summerWar2017Points"
			| "summerChallenge2017Damage"
			| "breakTheSafeAttempts"
			| "killingCampLevel"
			| "tourOfDestructionLevel",
			Metric
		>;
		forums: Record<"threads" | "comments" | "reactions" | "subscribed", Metric>;
		general: Record<string, Metric>;
		others: Record<
			| "contentPack"
			| "notifications"
			| "gemsExchangeOrders"
			| "refinedCashedOut"
			| "donationsReceived"
			| "couponsClaimed"
			| "reports"
			| "applications",
			Metric
		>;
		/**
		 * `others.donationsReceived` is in `donations.currency` (legacy SG$):
		 * donations in that currency + the legacy Buy Gems estimate. Donations in
		 * other currencies (Polar, USD) are listed separately, never mixed in.
		 */
		donations: {
			currency: string;
			otherCurrencies: {
				/** @deprecated major units; use `amountCents` (kept until 2027-01-31). */
				amount: number;
				amountCents: number;
				currency: string;
			}[];
		};
		players: {
			new: WindowCounts;
			/**
			 * null while no game play is recorded in the last year (no server
			 * has reported yet): the page hides these tiles instead of zeros.
			 */
			played: WindowCounts | null;
			/** Played in the window and joined before it; null like `played`. */
			returning: WindowCounts | null;
		};
		website: { emotes: Metric; loggedIn: WindowCounts };
	};
	players: {
		daily: SeriesPoint[];
		last24h: SeriesPoint[];
		windows: RangeSeries;
	};
	servers: {
		all: ServerUsageRow[];
		month: ServerUsageRow[];
		table: ServerSessionRow[];
	};
}

export interface StatisticsSnapshot {
	data: StatisticsData;
	generatedAt: string;
	/**
	 * IANA zone of the series' day (`YYYY-MM-DD`) and hour (`HH:00`) keys
	 * ("UTC", like every other day series in the API).
	 */
	timeZone: string;
}

export interface DisconnectRow {
	/** ISO timestamp of the disconnect. */
	at: string;
	id: string;
	ip: string;
	map: string;
	server: string;
	sessionTime: number;
}

export interface DisconnectCluster {
	/** Id of the leader row. */
	id: string;
	leader: DisconnectRow;
	members: (DisconnectRow & { gap: number })[];
}

/* ---------------------------------- novus --------------------------------- */

export type MvmDataset = "novus" | "classic";

export interface MissionInfo {
	author: string;
	difficulty: number;
	difficultyName: string;
	id: string;
	map: string;
	popfile: string;
	slug: string;
	title: string;
	waves: number;
}

export interface WaveStats {
	assists: number;
	canteens: number;
	cash: number;
	damage: number;
	deaths: number;
	giantDamage: number;
	giantKills: number;
	kills: number;
	score: number;
	tankDamage: number;
}

export interface WaveRow extends WaveStats {
	classId: number;
	className: string;
	endTick: number;
	id: string;
	mission: MissionInfo | null;
	playedAt: string;
	player: { name: string; steamId: string };
	session: string | null;
	startTick: number;
	success: boolean;
	time: number;
	tour: { name: string; type: string } | null;
	wave: number;
}

export interface MissionStatsRow extends WaveStats {
	classId: number;
	className: string;
	date: string;
	player: { name: string; steamId: string };
	session: string | null;
	time: number;
}

export interface GameListItem {
	code: string;
	playedAt: string;
	tour: { id: number | null; name: string; type: string } | null;
}

export interface GameDetail {
	code: string;
	completion: { date: string; time: number } | null;
	/** Demo link only when the mission succeeded (legacy NFO demo host). */
	demoUrl: string | null;
	mission: MissionInfo | null;
	missionStats: MissionStatsRow[];
	playedAt: string;
	players: { name: string; points: number; steamId: string }[];
	/** true = VICTORIOUS (mission completed), false = summed successful waves only. */
	succeeded: boolean;
	tour: { name: string; type: string } | null;
	waves: WaveRow[];
}

export interface WorldRecord {
	date: string;
	mission: string;
	player: { name: string; steamId: string };
	time: number;
	wave?: number;
}

export interface MapDetail {
	author: string;
	completions: MissionStatsRow[];
	dataset: MvmDataset;
	missionRecord: WorldRecord | null;
	missions: MissionInfo[];
	name: string;
	waveRecord: WorldRecord | null;
	waves: WaveRow[];
}

export interface MissionDetail {
	dataset: MvmDataset;
	mission: MissionInfo;
	/** Missions on the same map. */
	missions: MissionInfo[];
	/** Waves played per player on this map (desc). */
	players: { name: string; steamId: string; waves: number }[];
	waves: WaveRow[];
}

export interface ActivityLeaderboard {
	/** @deprecated always true (the board reads the social and forum data); kept until 2027-03-07. */
	available: boolean;
	items: ActivityRow[];
	/** @deprecated alias of `items` (removed after 2027-01-31). */
	rows: ActivityRow[];
}

export interface DisconnectClusters {
	available: boolean;
	clusters: DisconnectCluster[];
}

/** The Time played board's period: the last 7 UTC days, or all time. */
export type PlaytimePeriod = "all" | "week";

/** A row of the Time played board (#161). */
export interface PlaytimeRow {
	/** `null` for a SteamID with no site profile (a legacy all-time row). */
	player: PlayerRef | null;
	rank: number;
	/** Seconds on the game servers in the period. */
	seconds: number;
	steamId: string;
}

/** GET /api/stats/leaderboards/playtime: the top 25 of a period. */
export interface PlaytimeLeaderboard {
	items: PlaytimeRow[];
	period: PlaytimePeriod;
}

/** A row of the Richest board (#107): the in-game `!networth` figures in cents. */
export interface RichestRow {
	creditsCents: number;
	itemsCents: number;
	player: PlayerRef;
	rank: number;
	/** Credits plus the store value of every item owned. */
	totalCents: number;
}

/** GET /api/stats/leaderboards/richest: the top 25 by net worth. */
export interface RichestLeaderboard {
	/** ISO time the board was worked out (it is cached for 10 minutes). */
	computedAt: string;
	items: RichestRow[];
}

/**
 * An "around you" window of a board: up to 5 places above the signed-in
 * player, their own row, then the places below (10 rows, fewer at the top or
 * bottom). Empty when they are not on the board.
 */
export interface AroundYou<Row> {
	items: Row[];
}

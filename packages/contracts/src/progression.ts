/**
 * Progression API contracts (`/api/progression/*`: quests, contracts, dailies,
 * battle pass, seasons), shared by the server, web and native.
 */
import type { DailyRarity } from "./daily-contract-rules";
import type { DailyQuote } from "./daily-quotes";
import type { PageResult } from "./pagination";
import type { SeasonBoardStat, SeasonStats } from "./progression-season-stats";
import type { QuestSponsor } from "./quest-sponsor";
import type { SeasonRankDto } from "./season-rewards";
import type { PlayerRef } from "./stats";

export interface QuestSummary {
	description: string;
	enabled: boolean;
	/** ISO time it stops dropping; absent or null: no end (#1699). */
	endsAt?: string | null;
	hard: boolean;
	id: string;
	/** Only for Titan+ members (#370). */
	plusOnly?: boolean;
	points: number;
	/** Its rarity (#193), in place of `hard`; absent: none. */
	rarity?: DailyRarity;
	reward: number;
	/** Who fills it together (#196); absent: every player their own. */
	scope?: "party" | "server" | "team";
	/** Who pays for it (#174); absent: a normal one. */
	sponsor?: QuestSponsor;
	/** ISO time it starts to drop; absent or null: at once. */
	startsAt?: string | null;
}

export interface ActiveQuest extends QuestSummary {
	progress: number;
}

export interface ReportedQuest extends QuestSummary {
	lastReportAt: string | null;
	reports: number;
}

export interface QuestsResponse {
	active: ActiveQuest[] | null;
	disabled: QuestSummary[];
	gallery: QuestSummary[];
	reported: ReportedQuest[];
	signedIn: boolean;
}

export interface QuestReportItem {
	createdAt: string;
	description: string;
	id: string;
	legacyId: number | string | null;
	reporter: { avatar: string; name: string; steamId: string };
}

export interface QuestReportsResponse extends PageResult<QuestReportItem> {
	quest: QuestSummary;
}

export interface ContractTask {
	description: string;
	goal: number;
	id: string;
	/** The conditions of the task ("Maps: …", "Crits only"); absent on older answers. */
	notes?: string[];
	progress: number;
}

export interface AvailableContract {
	available: number;
	description: string;
	expireSeconds: number;
	id: string;
	lastStockedAt: string | null;
	legacyId: number | string | null;
	maxQuantity: number;
	name: string;
	nextExpiresAt: string | null;
	tasks: ContractTask[];
}

/**
 * A contract the player still holds: active, or finished and not claimed. The
 * optional fields are absent on answers from before they were added.
 */
export interface MyContract {
	acceptedAt: string | null;
	/** Finished: its reward waits for a claim. */
	completed: boolean;
	contract: { description: string; id: string; name: string } | null;
	/** ISO time its time limit runs out. */
	deadline?: string | null;
	/** ISO time the late fee is charged; null: finished, or it has no late time. */
	graceEndsAt?: string | null;
	id: string;
	/** Contract points so far, of `scoreGoal`. */
	score?: number;
	/** 0: its tasks count, each to its own goal. */
	scoreGoal?: number;
	status?: "active" | "complete";
	/** With a `scoreGoal`, the goal of a task is the points it pays per time. */
	tasks: ContractTask[];
}

export type DailyTaskKey =
	| "arcade"
	| "steamGroup"
	| "visit"
	| "comment"
	| "like"
	| "post"
	| "forumThread"
	| "forumComment"
	| "forumReact";

export interface DailyTask {
	available: boolean;
	/**
	 * Gems for completing the task; `null` for a task that pays no gems itself
	 * (`post`: it collects the streak reward, shown as "streak reward").
	 */
	gems: number | null;
	hint: string;
	href: string;
	key: DailyTaskKey;
	lastClaimedAt: string | null;
	manual: boolean;
	resetsAt: string | null;
	scope: "site" | "forum";
	title: string;
}

/** Robots a player destroys in MvM for one kill of the battle streak (#151). */
export const ROBOTS_PER_KILL = 10;

/**
 * Days in a row with enough play and kills on titan game servers (#151). A
 * missed UTC day resets it. Not the play streak (`play-streak.ts`), which
 * counts every day played and pays nothing.
 */
export interface BattleStreak {
	/** Minutes played today without the AFK ones, rounded down. */
	activeMinutes: number;
	/** Days in a row; 0 when a day was missed. Today counts once it is done. */
	days: number;
	doneToday: boolean;
	/** What today pays, or paid when it is done. */
	gems: number;
	/** Kills today, with `ROBOTS_PER_KILL` robots as one. */
	kills: number;
	/** The most a day pays, however long the streak. */
	maxGems: number;
	/** Kills and minutes a day needs to count. */
	minKills: number;
	minMinutes: number;
}

/**
 * What Steam says about the viewer and our group (#154). "private": the
 * profile hides its groups. "unavailable": Steam gave no answer.
 */
export type SteamGroupState =
	| "member"
	| "not-member"
	| "private"
	| "unavailable";

export interface SteamGroupStatus {
	state: SteamGroupState;
}

export interface DailiesState {
	/** Absent on answers from before it (#151). */
	battleStreak?: BattleStreak;
	gems: number;
	/** The quote of the day (#195); null while staff keep none. */
	quote?: DailyQuote | null;
	streak: {
		day: number;
		maxDay: number;
		pearls: {
			/** The last day of the streak also gives this chest (#152). */
			chest?: { name: string; quality: string };
			day: number;
			done: boolean;
			gems: number;
		}[];
	};
	tasks: DailyTask[];
	weekly: WeeklyPlaytimeTier[];
	/**
	 * Hours toward the weekly tiers: time on titan game servers only, last 7
	 * days (#1206). One decimal, rounded down.
	 */
	weeklyHours: number;
	/**
	 * When the granted weekly tiers open again (Monday 00:00 UTC). Absent on
	 * answers from before it (#4472).
	 */
	weeklyResetsAt?: string;
}

/**
 * A weekly playtime reward tier (reset every Monday). Granted in game the
 * moment the in-game weekly hours reach it; a tier the hours reach that was
 * not granted yet this week (e.g. after the Monday reset) is `claimable` on
 * titan.tf (POST /api/progression/dailies/weekly/:tier/claim) (#1206).
 */
export interface WeeklyPlaytimeTier {
	/** Reached by the in-game hours and not granted yet this week. */
	claimable: boolean;
	/** Granted this week (in game or on titan.tf). */
	claimed: boolean;
	hours: number;
	/** What the tier pays, one line per item ("Legendary Chest", "Legendary", 1). */
	items: { name: string; quality: string; qty: number }[];
	key: string;
	/** The whole reward in words: "Legendary Chest + 2x Supply Drop Fragments". */
	reward: string;
}

export interface WeeklyClaimResponse {
	/** The tier granted now; its items are in the inventory. */
	granted: WeeklyPlaytimeTier;
	/** Every tier after the claim (replaces `DailiesState.weekly`). */
	weekly: WeeklyPlaytimeTier[];
	weeklyHours: number;
}

export interface DailyClaimResponse {
	gems: number;
	state: DailiesState;
	streak?: number;
	task: DailyTaskKey;
}

export interface CampaignSummary {
	banner: string;
	ended: boolean;
	endsAt: string;
	id: string;
	name: string;
	slug: string;
	startsAt: string;
}

export interface RewardItem {
	description: string;
	id: string;
	image: string;
	/** Unique per reward row (the same item may appear twice on a level). */
	key: string;
	name: string;
	quality: string;
}

export interface BattlepassLevel {
	items: RewardItem[];
	level: number;
}

export interface BattlepassProgressView {
	level: number;
	maxSwords: number;
	/** Of the old campaigns; nothing gives swords on a season's pass. */
	swords: number;
	/** Battle pass XP towards the next level. */
	xp: number;
	xpPerLevel: number;
}

export interface BattlepassDetail {
	campaign: CampaignSummary;
	levels: BattlepassLevel[];
	maxLevel: number;
	progress: BattlepassProgressView | null;
}

/* -------------------------------------------------------------------------- */
/* Staff: /api/progression/admin/* (explicit DTOs; `_id` is a deprecated alias */
/* of `id`, kept until 2027-01-31)                                             */
/* -------------------------------------------------------------------------- */

export interface AdminQuestDto {
	/** @deprecated use `id` (removed after 2027-01-31). */
	_id: string;
	description: string;
	enabled: boolean;
	id: string;
	legacyId: number | string | null;
	points: number;
	reward: number;
}

export interface AdminCampaignDto {
	/** @deprecated use `id` (removed after 2027-01-31). */
	_id: string;
	banner: string;
	enabled: boolean;
	endsAt: string;
	id: string;
	legacyId: number | string | null;
	name: string;
	slug: string;
	startsAt: string;
}

export interface AdminContractDto {
	/** @deprecated use `id` (removed after 2027-01-31). */
	_id: string;
	/** Voice line played in game on accept (a path under sound/), null = the generic sound (#328). */
	acceptSound: string | null;
	chance: number;
	description: string;
	enabled: boolean;
	expireSeconds: number;
	id: string;
	legacyId: number | string | null;
	maxQuantity: number;
	name: string;
	/** Task templates (overview only); a contract with none is never offered. */
	taskCount?: number;
}

export interface AdminCampaignRewardDto {
	/** @deprecated use `id` (removed after 2027-01-31). */
	_id: string;
	campaignId: string;
	id: string;
	item: {
		id: string;
		image: string;
		name: string;
		quality: string | null;
	} | null;
	itemId: string;
	level: number;
}

/** GET /api/progression/admin/overview */
export interface ProgressionAdminOverview {
	campaigns: AdminCampaignDto[];
	contracts: AdminContractDto[];
	quests: AdminQuestDto[];
}

/* --------------------------------- seasons -------------------------------- */

/** A 1-month season (one UTC calendar month). Dates are ISO strings. */
export interface SeasonDto {
	/** Exclusive end: the 1st of the next month, 00:00 UTC, unless staff moved it (#872). */
	endsAt: string;
	frozenAt: string | null;
	name: string;
	number: number;
	/** Players in the frozen standings (0 while active). */
	players: number;
	/** When the top 100 rewards were paid (null before, and while active). */
	rewardsPaidAt: string | null;
	startsAt: string;
	status: "active" | "frozen";
}

/** Season level from season XP (curve: @hype/game-contract `season.ts`). */
export interface SeasonProgressDto {
	level: number;
	/** 0..1 share of the current level done. */
	progress: number;
	xp: number;
	xpForNextLevel: number;
	xpIntoLevel: number;
}

/** GET /api/progression/seasons */
export interface SeasonsResponse {
	/** The latest season (active, or frozen until the next one opens); null before Season 1. */
	current: SeasonDto | null;
	/** Every season, newest first. */
	items: SeasonDto[];
}

export interface SeasonCountry {
	code: string;
	name: string;
}

export interface SeasonLeaderboardRow {
	country: SeasonCountry | null;
	level: number;
	/** The leaderboard player card (name tags included). */
	player: PlayerRef;
	/** Competition rank (ties share it): global, or inside the country. */
	rank: number;
	/** Every season stat (0 for the ones the player has none of yet). */
	stats: SeasonStats;
	/** What the board ranks by: the season XP, or the picked stat as stored. */
	value: number;
	xp: number;
}

/**
 * GET /api/progression/seasons/:number/leaderboard?country=XX&stat=kills
 * (top 100). `stat` defaults to season XP; a stat board lists only players
 * with more than 0 of it.
 */
export interface SeasonLeaderboardResponse {
	country: SeasonCountry | null;
	/** Final standings (frozen at season end) instead of live XP. */
	frozen: boolean;
	items: SeasonLeaderboardRow[];
	season: SeasonDto;
	/** What the board is ranked by. */
	stat: SeasonBoardStat;
}

/**
 * GET /api/progression/seasons/:number/around?country=XX&stat=kills (signed
 * in): up to 5 players above the viewer, the viewer, then the ones below, 10
 * rows in all, ranked like the board. Empty when the viewer is not on it.
 */
export interface SeasonAroundResponse {
	items: SeasonLeaderboardRow[];
}

/** GET /api/progression/seasons/:number/countries (countries with players, most players first). */
export interface SeasonCountriesResponse {
	items: (SeasonCountry & { players: number })[];
}

/** Placement badges (global rank) and level milestones 5, 15, 30 and 50. */
export type SeasonBadgeKind =
	| "top1"
	| "top10"
	| "top100"
	| "level5"
	| "level15"
	| "level30"
	| "level50";

export interface SeasonBadgeDto {
	awardedAt: string;
	kind: SeasonBadgeKind;
	label: string;
	season: number;
}

/** A player's standing in one season: live for the active season, final once frozen. */
export interface SeasonStandingDto extends SeasonProgressDto {
	country: SeasonCountry | null;
	countryRank: number | null;
	frozen: boolean;
	/**
	 * Place on the global board, from 1. 0: not ranked, the account is left out
	 * of the season standings by staff (it keeps its season XP and level).
	 */
	rank: number;
	season: number;
}

/** GET /api/progression/seasons/me?season=N (signed in; default: current season). */
export interface MySeasonResponse {
	season: SeasonDto | null;
	/** Null when the player has no season XP yet. */
	standing: SeasonStandingDto | null;
}

/** GET /api/progression/seasons/players/:steamId (profile card). */
export interface PlayerSeasonsResponse {
	badges: SeasonBadgeDto[];
	current: {
		season: SeasonDto;
		standing: SeasonStandingDto | null;
	} | null;
	/** Final standings of past seasons, newest first. */
	history: SeasonStandingDto[];
	/** Rank badges: paid top 100 places, newest season first. */
	ranks: SeasonRankDto[];
}

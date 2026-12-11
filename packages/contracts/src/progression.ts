/**
 * Progression API contracts (`/api/progression/*`: quests, contracts, dailies,
 * battle pass, seasons), shared by the server, web and native.
 */
import type { PageResult } from "./pagination";
import type { PlayerRef } from "./stats";

export interface QuestSummary {
	description: string;
	enabled: boolean;
	hard: boolean;
	id: string;
	points: number;
	reward: number;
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

export interface MyContract {
	acceptedAt: string | null;
	completed: boolean;
	contract: { description: string; id: string; name: string } | null;
	id: string;
	tasks: ContractTask[];
}

export type DailyTaskKey =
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

export interface DailiesState {
	gems: number;
	streak: {
		day: number;
		maxDay: number;
		pearls: { day: number; done: boolean; gems: number }[];
	};
	tasks: DailyTask[];
	weekly: { claimed: boolean; hours: number; key: string }[];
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
	swords: number;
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
	chance: number;
	description: string;
	enabled: boolean;
	expireSeconds: number;
	id: string;
	legacyId: number | string | null;
	maxQuantity: number;
	name: string;
	/** Season id when this is a season contract (counts toward that season's Flair reward). */
	season: string | null;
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
	/** Exclusive end (the 1st of the next month, 00:00 UTC). */
	endsAt: string;
	frozenAt: string | null;
	name: string;
	number: number;
	/** Players in the frozen standings (0 while active). */
	players: number;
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
	xp: number;
}

/** GET /api/progression/seasons/:number/leaderboard?country=XX (top 100). */
export interface SeasonLeaderboardResponse {
	country: SeasonCountry | null;
	/** Final standings (frozen at season end) instead of live XP. */
	frozen: boolean;
	items: SeasonLeaderboardRow[];
	season: SeasonDto;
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
}

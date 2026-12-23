/**
 * Challenges API contracts (`/api/challenges/*`), shared by the server, web
 * and native. The server's challenges services return exactly these shapes.
 */
import type { CommunityReward } from "./community-rewards";
import type { LawMapRule, TfClassName } from "./contracts-hub";
import type { SeasonChestTier } from "./season-rewards";

export type UserChallengeStatus = "active" | "completed" | "disabled";
export type SetBucket =
	| "available"
	| "active"
	| "disabled"
	| "completed"
	| "expired";

export interface RewardView {
	description: string;
	image: string;
	itemId: string;
	label: string;
	legacyItemId: number | null;
	name: string;
	quality: string;
	quantity: number;
	type: string;
}

export interface UserView {
	avatar: string;
	name: string;
	nameColor: string;
	steamId: string;
	userId: string;
}

export interface ActivationResult {
	activeCount: number;
	categoryId: string;
	setId: string;
	setName: string;
	status: "accepted" | "reenabled" | "disabled" | "redeemed";
}

export interface ChallengeLeaderboardRow {
	completedAt: string | null;
	percent: number;
	pinned: boolean;
	points: number;
	progress: number;
	receivedAt: string;
	status: UserChallengeStatus;
	/** Seconds between accepting and completing (null unless completed with a recorded date). */
	timeTakenSeconds: number | null;
	user: UserView | null;
}

export interface SetLeaderboardRow {
	completed: number;
	percent: number;
	receivedAt: string;
	status: "in_progress" | "completed";
	total: number;
	user: UserView | null;
}

interface LeaderboardBase {
	description: string;
	id: string;
	name: string;
	/** Players with progress on this challenge / set (may exceed `rows.length`). */
	participants: number;
}

export interface ChallengeLeaderboard extends LeaderboardBase {
	rows: ChallengeLeaderboardRow[];
	type: "challenge";
}

export interface SetLeaderboard extends LeaderboardBase {
	rows: SetLeaderboardRow[];
	type: "set";
}

export type Leaderboard = ChallengeLeaderboard | SetLeaderboard;

export interface CommunityWeek {
	challengeName: string;
	completedAt: string | null;
	expiresAt: string;
	goal: number;
	id: string;
	participants: number;
	percent: number;
	progress: number;
	/**
	 * This week pays by place when it ends (#1406, ./community-rewards).
	 * Missing or false: a week from before that, everyone gets the same chest.
	 */
	rewardsByPlace?: boolean;
	startedAt: string;
	status: "active" | "completed";
	topContributors: { points: number; user: UserView | null }[];
	week: number;
}

/** A chest of the community rewards as the store item it is. */
export type CommunityChestItem = Pick<
	RewardView,
	"description" | "image" | "itemId" | "name" | "quality" | "type"
>;

/** What a week really paid, from the payments themselves. */
export interface CommunityWeekPaid {
	/** The Legendary chest for everyone who helped was given out. */
	everyone: boolean;
	/**
	 * All that was paid by place when the week ended, added up; null for a week
	 * without it (from before the rewards by place, or not paid yet).
	 */
	places: CommunityReward | null;
}

/**
 * One of the last weeks. The optional parts are missing from older servers;
 * `paid` is null when nothing was paid.
 */
export interface RecentCommunityWeek {
	challengeName: string;
	completedAt: string | null;
	goal: number;
	id: string;
	paid?: CommunityWeekPaid | null;
	participants?: number;
	percent: number;
	progress: number;
	status: string;
	/** The best few, first place first; only players with a profile. */
	topContributors?: { points: number; user: UserView }[];
	week: number;
}

export interface CommunityOverview {
	/** The chests of the rewards by tier; one the store lacks is left out. */
	chests?: Partial<Record<SeasonChestTier, CommunityChestItem>>;
	current: CommunityWeek | null;
	recent: RecentCommunityWeek[];
	/**
	 * The signed-in viewer's part of the current week; null when signed out
	 * or no week runs. Optional: older servers do not send it.
	 */
	you?: CommunityPart | null;
}

/**
 * A player's points this week and place among contributors (null at 0, and
 * for an account staff left out of the seasons).
 */
export interface CommunityPart {
	points: number;
	rank: number | null;
}

export interface FactoryLimits {
	/** Most of one reward item per pack/challenge (5 for non-root staff). */
	maxRewardQuantity: number;
	/** Non-root packs need 1..maxUses uses; null = unlimited (0) allowed. */
	maxUses: number | null;
	/** Gift cards, Titan+ passes and EXP packs may be attached (root). */
	valueItems: boolean;
}

export interface FactoryOptions {
	categories: {
		description: string;
		enabled: boolean;
		id: string;
		name: string;
	}[];
	isRoot: boolean;
	/** Older API builds omit it. */
	limits?: FactoryLimits;
	modules: { code: string; description: string; id: string }[];
	sets: {
		categoryName: string;
		code: string;
		description: string;
		enabled: boolean;
		expiresAt: string | null;
		id: string;
		name: string;
		/** null: imported pack without an unlock date. */
		unlockAt: string | null;
		uses: number;
		usesRemaining: number;
	}[];
}

export interface RewardItemOption {
	id: string;
	image: string;
	legacyItemId: number | null;
	name: string;
	quality: string;
	type: string;
}

/**
 * The rules a step is played under, read from its Titan Law filter: the chips
 * under its task on the Campaign tab (titan#1329).
 */
export interface HubStepRules {
	/** The classes it counts for. Empty: any class. */
	classes: TfClassName[];
	/** The maps it counts on: a name ("pl_badwater") or part of one ("arena_"). */
	maps: LawMapRule[];
	/** The game modes it counts in, as the rules name them ("payload"). */
	modes: string[];
	/**
	 * The events have to fall within `seconds`: from the round start when
	 * `fromStart`, else of each other (a mission: from its first wave to the
	 * win). Null: no time limit.
	 */
	timeLimit: { fromStart: boolean; seconds: number } | null;
}

export interface HubChallenge {
	description: string | null;
	id: string;
	/**
	 * Not unlocked yet. With an unlock date it still shows its name, task and
	 * rewards (a preview); with none its details stay hidden.
	 */
	locked: boolean;
	name: string | null;
	/** The user has a row for this challenge (it shows in the user's tabs). */
	owned: boolean;
	pinned: boolean;
	points: number | null;
	progress: number;
	rewards: RewardView[];
	/** Absent when the step has no class, map, mode or time rule (or is hidden). */
	rules?: HubStepRules;
	status: UserChallengeStatus | null;
	/** null on legacy challenges imported without an unlock date (always locked). */
	unlockAt: string | null;
}

export interface HubBonus {
	completed: number;
	label: string;
	target: number;
}

export interface HubSet {
	/** Bonus row as shown in the Available tab (whole set, 0 completed). */
	bonusAvailable: HubBonus | null;
	/** Bonus row as shown in the user's tabs (owned rows, completed count). */
	bonusMine: HubBonus | null;
	buckets: SetBucket[];
	categoryId: string;
	challenges: HubChallenge[];
	description: string;
	/**
	 * The event it is the campaign of (#1495): unlocked by joining the event's
	 * server, and counted there only. null or absent: none.
	 */
	event?: { id: string; title: string } | null;
	expired: boolean;
	expiresAt: string | null;
	hasCode: boolean;
	host: UserView | null;
	id: string;
	/** Its own picture or that of its event. null or absent: its group's. */
	image?: string | null;
	/** Prerequisites unmet: names of the sets still to complete. */
	lockedBy: string[];
	name: string;
	/** Months of Titan Plus paid with the set bonus (0: none). */
	plusMonths: number;
	/** sum(progress) / sum(points) over the user's unlocked challenges. */
	progressPercent: number;
	rewards: RewardView[];
}

export interface HubCategory {
	/** Legacy value: a URL, `assets/...`, "" or `animated_rainbow`. See `bannerImage`. */
	banner: string;
	description: string;
	id: string;
	name: string;
	sets: HubSet[];
}

export interface Hub {
	activeCount: number;
	activeLimit: number;
	activeWarning: number;
	categories: HubCategory[];
	now: string;
}

const SPACE = /\s/;
const SITE_PATH = /^[\w.-]+\//;

/**
 * The image of a group banner (the art of its packs), or null when the
 * banner is not a picture ("" and `animated_rainbow` were drawn by the old
 * site). Legacy banners can be site relative (`assets/images/...`, served at
 * `/assets/...`) or plain http, which the site's image policy blocks.
 */
export function bannerImage(banner: string): string | null {
	const value = banner.trim();
	if (value === "" || value === "animated_rainbow" || SPACE.test(value)) {
		return null;
	}
	if (value.startsWith("https://") || value.startsWith("/")) {
		return value.startsWith("//") ? `https:${value}` : value;
	}
	if (value.startsWith("http://")) {
		return `https://${value.slice("http://".length)}`;
	}
	return SITE_PATH.test(value) && !value.includes(":") ? `/${value}` : null;
}

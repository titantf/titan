/**
 * Challenges API contracts (`/api/challenges/*`), shared by the server, web
 * and native. The server's challenges services return exactly these shapes.
 */
import type {
	RewardAllowance,
	RewardLimits,
	RewardSpan,
} from "./challenge-reward-limit";
import type { CommunityWeekBonus } from "./community-bonus";
import type { CommunityOvertime } from "./community-overtime";
import type { CommunityReward } from "./community-rewards";
import type { LawMapRule, TfClassName } from "./contracts-hub";
import type { SeasonChestTier } from "./season-rewards";

export type UserChallengeStatus = "active" | "completed" | "disabled";
export type SetBucket =
	"available" | "active" | "disabled" | "completed" | "expired";

/** When a challenge with several objectives is done: all of them, or any one. */
export const CHALLENGE_COMPLETIONS = ["all", "any"] as const;
export type ChallengeCompletion = (typeof CHALLENGE_COMPLETIONS)[number];
/** Most objectives of one challenge (#248). titan-challenges reads no more. */
export const MAX_CHALLENGE_OBJECTIVES = 5;

export interface RewardView {
	/** A title's own colour, RRGGBB, for its preview (#1715). */
	color?: string;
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
	status: "accepted" | "reenabled" | "disabled" | "redeemed" | "unlocked";
}

/** A player who completed the step (#1740) or the whole campaign (#2020). */
export interface ChallengeLeaderboardRow {
	/** null: completed before the date was kept. */
	completedAt: string | null;
	/** The place among everyone who completed it, from 1. */
	rank: number;
	/** Seconds between accepting and completing (null without a recorded date). */
	timeTakenSeconds: number | null;
	user: UserView | null;
}

interface LeaderboardBase {
	description: string;
	id: string;
	name: string;
	/** Players who completed it, over all pages. */
	participants: number;
	rows: ChallengeLeaderboardRow[];
}

export interface ChallengeLeaderboard extends LeaderboardBase {
	type: "challenge";
}

export interface SetLeaderboard extends LeaderboardBase {
	type: "set";
}

export type Leaderboard = ChallengeLeaderboard | SetLeaderboard;

export interface CommunityWeek {
	/**
	 * What every server gets for some hours once the goal is met (#335); null
	 * when staff set none. Missing from older servers.
	 */
	bonus?: CommunityWeekBonus | null;
	challengeName: string;
	completedAt: string | null;
	expiresAt: string;
	goal: number;
	id: string;
	/**
	 * Overtime (#1970): the goal is met and the week still runs, so more points
	 * fill the stages. Null before the goal; missing from older servers.
	 */
	overtime?: CommunityOvertime | null;
	participants: number;
	percent: number;
	progress: number;
	/** What this week's rewards are multiplied by (#148); missing: x1. */
	rewardMultiplier?: number;
	/**
	 * This week pays by place when it ends (#1406, ./community-rewards).
	 * Missing or false: a week from before that, everyone gets the same chest.
	 */
	rewardsByPlace?: boolean;
	/** The rules it counts under; missing: none, or an older server. */
	rules?: HubStepRules;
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
	/** What the week's rewards were multiplied by (#148); missing: x1. */
	rewardMultiplier?: number;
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
	/** The points of those earned in Overtime (#1970); only in Overtime. */
	overtimePoints?: number;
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
	/** The limit on challenge rewards (#219). Older API builds omit it. */
	rewardLimits?: RewardLimits & { canEdit: boolean };
	sets: {
		categoryName: string;
		code: string;
		description: string;
		enabled: boolean;
		expiresAt: string | null;
		id: string;
		name: string;
		/** For new players only (#2089). Absent: for everyone. */
		newPlayersOnly?: boolean;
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
	/** Where it does not count; absent when it has no such rule. */
	not?: { maps: LawMapRule[]; modes: string[] };
	/**
	 * The events have to fall within `seconds`: from the round start when
	 * `fromStart`, else of each other (a mission: from its first wave to the
	 * win). Null: no time limit.
	 */
	timeLimit: { fromStart: boolean; seconds: number } | null;
}

/** One objective of a step that asks for several things (#248). */
export interface HubObjective {
	goal: number;
	name: string;
	progress: number;
	/** Absent when it has no class, map, mode or time rule. */
	rules?: HubStepRules;
}

export interface HubChallenge {
	/** With `objectives`: do them all, or any one. */
	completion?: ChallengeCompletion;
	description: string | null;
	id: string;
	/**
	 * Not unlocked yet. With an unlock date it still shows its name, task and
	 * rewards (a preview); with none its details stay hidden.
	 */
	locked: boolean;
	name: string | null;
	/**
	 * Its objectives when it has several (#248): `points` is then how many of
	 * them finish the step and `progress` how many are done. Absent: one goal.
	 */
	objectives?: HubObjective[];
	/** Counts from this many hours after the start of the pack (#2089). */
	opensAfterHours?: number;
	/**
	 * With `opensAfterHours`: when it opens for a viewer who has the pack.
	 * Absent once it is open.
	 */
	opensAt?: string;
	/** The user has a row for this challenge (it shows in the user's tabs). */
	owned: boolean;
	pinned: boolean;
	points: number | null;
	progress: number;
	/** Finished over this limit (#219): it paid none of its rewards. */
	rewardLimited?: RewardSpan;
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
	/** When a pack with a `gemPrice` becomes free. null: never. */
	freeAt?: string | null;
	/**
	 * Gems the viewer pays to unlock it (#190). Absent: free, or theirs
	 * already.
	 */
	gemPrice?: number;
	hasCode: boolean;
	host: UserView | null;
	id: string;
	/** Its own picture or that of its event. null or absent: its group's. */
	image?: string | null;
	/** Prerequisites unmet: names of the sets still to complete. */
	lockedBy: string[];
	name: string;
	/** For new players only (#2089): it starts with their first join. */
	newPlayersOnly?: boolean;
	/** Staff put its steps in this order; otherwise their names give it. */
	ownOrder?: boolean;
	/** Months of Titan Plus paid with the set bonus (0: none). */
	plusMonths: number;
	/** sum(progress) / sum(points) over the user's unlocked challenges. */
	progressPercent: number;
	rewards: RewardView[];
	/** When it opened, for the "Newest" sort. Absent on an older answer. */
	unlockAt?: string | null;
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
	/** The limit on challenge rewards (#219). Absent: staff set none. */
	rewardLimit?: RewardAllowance;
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

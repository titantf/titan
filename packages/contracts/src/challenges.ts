/**
 * Challenges API contracts (`/api/challenges/*`), shared by the server, web
 * and native. The server's challenges services return exactly these shapes.
 */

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
	startedAt: string;
	status: "active" | "completed";
	topContributors: { points: number; user: UserView | null }[];
	week: number;
}

export interface CommunityOverview {
	current: CommunityWeek | null;
	recent: {
		challengeName: string;
		completedAt: string | null;
		goal: number;
		id: string;
		percent: number;
		progress: number;
		status: string;
		week: number;
	}[];
}

export interface LawModuleRow {
	code: string;
	description: string;
	id: string;
	legacyId: number | null;
	special: string;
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

export interface HubChallenge {
	description: string | null;
	id: string;
	/** Not unlocked yet: shown as "???" with an unlock countdown; details hidden. */
	locked: boolean;
	name: string | null;
	/** The user has a row for this challenge (it shows in the user's tabs). */
	owned: boolean;
	pinned: boolean;
	points: number | null;
	progress: number;
	rewards: RewardView[];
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
	expired: boolean;
	expiresAt: string | null;
	hasCode: boolean;
	host: UserView | null;
	id: string;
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

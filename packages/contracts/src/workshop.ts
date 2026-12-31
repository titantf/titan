/**
 * Workshop API contracts (`/api/workshop/*`: community votes + workshop
 * submissions), shared by the server, web and native. Dates are ISO strings
 * on the wire.
 *
 * Every mutation takes an `Idempotency-Key` header (`idempotent()` on the
 * server); `POST /votes` additionally stores the key on the vote under a
 * unique index, so a retried creation never spends a second voting ticket.
 */
import type { MissionCheck, MissionWaveSummary } from "./mission-submissions";
import type { CursorPage, PageResult } from "./pagination";
import type { MissionTier } from "./staff-map-pools";
import type { VoteBetsView } from "./vote-bets";
import type { WorkshopDesignView } from "./workshop-designs";
import type {
	SubmissionCollections,
	SubmissionSocial,
} from "./workshop-social";

/**
 * Where a vote or a submission stands. `changes`: staff asked the maker of a
 * mission for changes (./mission-submissions); nothing else has it.
 */
export type ReviewResult =
	| "pending"
	| "accepted"
	| "changes"
	| "closed"
	| "closed_mod";

/** What a community vote is about (#399). */
export type VoteCategory = "bug" | "suggestion" | "none";

export interface Author {
	avatar: string;
	id: string;
	level: number;
	name: string;
	nameColor: string;
	/** Rebirths so far, for the badge window (#1916). Absent without one. */
	rebirths?: number;
	steamId: string | null;
}

/* ---------------------------------- votes --------------------------------- */

export interface VoteCard {
	allowMultiple: boolean;
	allowVotingTickets: boolean;
	banner: string;
	category: VoteCategory;
	createdAt: string;
	deleted: boolean;
	distribution:
		| { optionId: string; percentage: number; text: string; winner: boolean }[]
		| null;
	endsAt: string | null;
	expired: boolean;
	id: string;
	maxReward: number;
	minReward: number;
	official: boolean;
	/** One option is the correct answer (#394): cents for picking it, or 0. */
	quiz: { reward: number } | null;
	responded: boolean;
	result: ReviewResult;
	statusLabel: string;
	tags: string[];
	title: string;
	views: number;
	votes: number;
	votingTickets: number;
}

export interface VoteBoard {
	closed: VoteCard[];
	featured: VoteCard[];
	open: VoteCard[];
}

/** `GET /api/workshop/votes/mine?cursor=&limit=` — newest first. */
export type MyVotesPage = CursorPage<MyVote>;

export interface MyVote {
	createdAt: string;
	deleted: boolean;
	endsAt: string | null;
	id: string;
	result: ReviewResult;
	tags: string[];
	title: string;
	views: number;
}

/** One option of a vote, with how many picked it. */
export interface VoteResultRow {
	count: number;
	optionId: string;
	percentage: number;
	text: string;
	ticketCount: number;
	winner: boolean;
}

/**
 * The quiz of a vote (#394). Until the vote is over nobody gets the answer, the
 * author and staff included: `answer`, `right` and `paid` are null.
 */
export interface VoteQuizView {
	answer: { optionId: string; text: string } | null;
	/** Cents the viewer got; null when nothing was paid (yet). */
	paid: number | null;
	/** Cents for each voter who picks the correct answer; 0 = none. */
	reward: number;
	/** Did the viewer pick it; null also without a normal vote. */
	right: boolean | null;
}

export interface VoteDetail {
	/** Bets with Lucky Coins on the outcome (#397); null without them. */
	bets: VoteBetsView | null;
	/** Total comments; the comments are those of the page (./comment-pages). */
	commentCount: number;
	expired: boolean;
	me: {
		responded: boolean;
		reward: number;
		ticketBalance: number;
		ticketsUsed: number;
		votedAt: string | null;
		votedFor: string[];
	} | null;
	options: { id: string; text: string }[];
	permissions: {
		canAccept: boolean;
		canClose: boolean;
		canEdit: boolean;
		/** Staff can turn the bets on or off. */
		canSetBets: boolean;
	};
	/** null: the vote has no correct answer. */
	quiz: VoteQuizView | null;
	results: VoteResultRow[] | null;
	resultsHidden: boolean;
	stats: {
		uniqueVoters: number;
		views: number;
		votes: number;
		votingTickets: number;
	};
	vote: {
		allowMultiple: boolean;
		allowVotingTickets: boolean;
		author: Author;
		banner: string;
		category: VoteCategory;
		createdAt: string;
		deleted: boolean;
		description: string;
		descriptionHtml: string;
		/** The last edit; an edit names the one it began with (#6073). */
		editedAt?: string | null;
		endsAt: string | null;
		id: string;
		maxReward: number;
		minReward: number;
		official: boolean;
		parentId: string | null;
		remarks: string;
		repeatInterval: string;
		result: ReviewResult;
		tags: string[];
		title: string;
	};
	votingOpen: boolean;
}

/* -------------------------------- workshop -------------------------------- */

export type WorkshopType = "Item" | "Weapon" | "Map" | "Mission" | "Other";

export interface RatingSummary {
	enough: boolean;
	no: number;
	percentage: number;
	stars: number;
	total: number;
	yes: number;
}

/** A submission card; `SubmissionSocial` = votes, score, favourites, the viewer's own. */
export interface WorkshopListItem extends SubmissionSocial {
	author: Author;
	deleted: boolean;
	id: string;
	rating: RatingSummary;
	result: ReviewResult;
	subtitle: string;
	thumbnail: string;
	title: string;
	type: WorkshopType;
}

/** `GET /api/workshop/submissions` — numbered pager (legacy 30 per page). */
export type WorkshopList = PageResult<WorkshopListItem>;

export interface WorkshopFilters {
	item: { id: string | null; name: string }[];
	map: { id: string | null; name: string }[];
	/** Difficulties: the labels of `MISSION_TIERS`; `id` is the tier. */
	mission: { id: string | null; name: string }[];
	/** Maps that have a mission here. */
	missionMaps: string[];
}

/** `waves` of the list query: how many waves a mission of that length has. */
export const MISSION_LENGTHS = {
	long: { max: null, min: 7 },
	medium: { max: 6, min: 4 },
	short: { max: 3, min: 1 },
} as const;
export type MissionLength = keyof typeof MISSION_LENGTHS;

/** `rafmod` of the list query: only missions that need it, or that do not. */
export type MissionRafmodFilter = "no" | "yes";

/** A mission of the Mission Maker on its Workshop page (#1490, #1531). */
export interface WorkshopMissionView {
	/** Players may open a copy of it in the Mission Maker. */
	allowCopy: boolean;
	/** The version on the servers; null before the first approval. */
	approvedVersion: number | null;
	/** The viewer is staff who decide on it: show the review buttons. */
	canReview: boolean;
	/** Warnings of the checks, for its maker and staff; else empty. */
	checks: MissionCheck[];
	/** Credits of all waves together. */
	credits: number;
	map: string;
	needsRafmod: boolean;
	/** Servers whose mission pool has it on now; empty until accepted. */
	servers: { id: string; name: string }[];
	/** The saved mission in the Mission Maker, for its maker and staff. */
	slug: string | null;
	tier: MissionTier;
	/** The newest version sent in. */
	version: number;
	waveList: MissionWaveSummary[];
}

/** `GET /submissions/:id/mission-copy`: opens in the Mission Maker as new. */
export interface WorkshopMissionCopy {
	map: string;
	name: string;
	/** The popfile. */
	pop: string;
}

export const WORKSHOP_MISSION_ERROR_CODES = {
	/** 403: its maker does not allow copies. */
	copyNotAllowed: "COPY_NOT_ALLOWED",
	/** 422: missions come from the Mission Maker, not from the form. */
	pickAMission: "PICK_A_MISSION",
	/** 409: staff accept it into mission pools, not with a plain accept. */
	reviewMission: "REVIEW_MISSION",
} as const;

export interface WorkshopSubmission {
	author: Author;
	createdAt: string;
	creator: boolean;
	deleted: boolean;
	description: string;
	descriptionHtml: string;
	file: string;
	id: string;
	itemDescription: string;
	itemFunction: string;
	itemImage: string;
	itemName: string;
	itemPrice: number;
	itemRarity: string;
	itemType: string;
	mapTypes: string[];
	missionTypes: string[];
	remarks: string;
	result: ReviewResult;
	source: string;
	tags: string[];
	thumbnail: string;
	title: string;
	type: WorkshopType;
	updatedAt: string;
	views: number;
	weaponClass: string[];
	weaponDescription: string;
	weaponImage: string;
	weaponName: string;
	weaponRarity: string;
	weaponSlot: string;
}

export interface WorkshopDetail extends SubmissionSocial {
	changelogs: {
		author: Author;
		createdAt: string;
		description: string;
		id: string;
		title: string;
	}[];
	/** "In N collections": public collections that hold it (`./workshop-social`). */
	collections: SubmissionCollections;
	/** Total comments; the comments are those of the page (./comment-pages). */
	commentCount: number;
	/** Made in the Item Designer (`./workshop-designs`); null for everything else. */
	design: WorkshopDesignView | null;
	images: { description: string; id: string; title: string; url: string }[];
	/** Made in the Mission Maker; null for everything else. */
	mission: WorkshopMissionView | null;
	myRating: { createdAt: string; response: boolean } | null;
	permissions: {
		canClose: boolean;
		canEdit: boolean;
		/** Staff may put this closed one to a new staff vote. */
		canReview: boolean;
	};
	rating: RatingSummary;
	/** The open staff vote on it (`./workshop-reviews`); only staff get it. */
	staffReviewId: string | null;
	stats: { description: string; id: string; type: string }[];
	submission: WorkshopSubmission;
}

/* -------------------------------- mutations ------------------------------- */

/** `POST /votes` → 201 (200 when the same key already created the vote). */
export interface CreateVoteResult {
	id: string;
	replayed: boolean;
}

/** `POST /votes/:id/ballots` — `payout` in credit cents (0 for ticket votes). */
export interface CastVoteResult {
	payout: number;
	ticket: boolean;
}

/** `POST /votes/:id/ballots` body. */
export interface CastVoteBody {
	optionIds: string[];
	/** Spend one voting ticket per option instead of a normal ballot. */
	ticket?: boolean;
}

/** `POST /votes`, `PATCH /votes/:id` body. Rewards are cents (root only). */
export interface VoteBody {
	allowMultiple?: boolean;
	allowVotingTickets?: boolean;
	banner?: string;
	/** Left out on an edit: the vote keeps its category. */
	category?: VoteCategory;
	description?: string;
	endsAt?: string | null;
	maxReward?: number;
	minReward?: number;
	official?: boolean;
	options?: string[];
	/**
	 * One option is the correct answer (#394). null: none. Left out on an edit:
	 * as it was. `correctOption` is its place in `options` (left out on an edit:
	 * the stored one); `reward` is cents for each voter who picks it.
	 */
	quiz?: { correctOption?: number; reward?: number } | null;
	tags?: string[];
	title: string;
}

/** `GET /votes/tickets`. */
export interface VotingTicketBalance {
	count: number;
}

/** `POST /submissions/:id/rating` → the new summary. */
export type RateSubmissionResult = RatingSummary;

/** `POST /votes/:id/close`, `POST /submissions/:id/close|accept`. */
export interface ReviewChangeResult {
	result: ReviewResult;
}

/** Created resources (`POST /submissions`, filters). */
export interface CreatedId {
	id: string;
}

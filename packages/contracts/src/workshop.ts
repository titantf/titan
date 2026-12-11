/**
 * Workshop API contracts (`/api/workshop/*`: community votes + workshop
 * submissions), shared by the server, web and native. Dates are ISO strings
 * on the wire.
 *
 * Every mutation takes an `Idempotency-Key` header (`idempotent()` on the
 * server); `POST /votes` additionally stores the key on the vote under a
 * unique index, so a retried creation never spends a second voting ticket.
 */
import type { CursorPage, PageResult } from "./pagination";
import type { WorkshopDesignView } from "./workshop-designs";
import type {
	SubmissionCollections,
	SubmissionSocial,
} from "./workshop-social";

export type ReviewResult = "pending" | "accepted" | "closed" | "closed_mod";

export interface Author {
	avatar: string;
	id: string;
	level: number;
	name: string;
	nameColor: string;
	steamId: string | null;
}

export interface CommentItem {
	author: Author;
	createdAt: string;
	id: string;
	messageHtml: string;
}

/** `GET /votes/:id/comments`, `GET /submissions/:id/comments` — oldest first. */
export type CommentPage = CursorPage<CommentItem>;

/* ---------------------------------- votes --------------------------------- */

export interface VoteCard {
	allowMultiple: boolean;
	allowVotingTickets: boolean;
	banner: string;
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

export interface VoteDetail {
	/** Total comments; the thread itself is `GET /votes/:id/comments`. */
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
	permissions: { canAccept: boolean; canClose: boolean; canEdit: boolean };
	results:
		| {
				count: number;
				optionId: string;
				percentage: number;
				text: string;
				ticketCount: number;
				winner: boolean;
		  }[]
		| null;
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
		createdAt: string;
		deleted: boolean;
		description: string;
		descriptionHtml: string;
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
	mission: { id: string | null; name: string }[];
}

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
	/** Total comments; the thread itself is `GET /submissions/:id/comments`. */
	commentCount: number;
	/** Made in the Item Designer (`./workshop-designs`); null for everything else. */
	design: WorkshopDesignView | null;
	images: { description: string; id: string; title: string; url: string }[];
	myRating: { createdAt: string; response: boolean } | null;
	permissions: { canAccept: boolean; canClose: boolean; canEdit: boolean };
	rating: RatingSummary;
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
	description?: string;
	endsAt?: string | null;
	maxReward?: number;
	minReward?: number;
	official?: boolean;
	options?: string[];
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

/** Created resources (`POST /submissions`, comments, filters). */
export interface CreatedId {
	id: string;
}

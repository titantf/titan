/**
 * Workshop votes, favourites and collections (`/api/workshop/submissions/:id/vote`,
 * `…/favourite`, `/api/workshop/favourites`, `/api/workshop/collections/*`).
 * Dates are ISO strings on the wire. Nothing here moves credits, gems or
 * items: a vote or a favourite never pays a reward.
 */
import type { PageResult } from "./pagination";
import type { Author, WorkshopListItem } from "./workshop";

/* --------------------------------- limits --------------------------------- */

/** Favourites one player can keep, per kind (submissions, collections). */
export const WORKSHOP_FAVOURITES_MAX = 500;
/** Collections one player can own. */
export const WORKSHOP_COLLECTIONS_MAX = 50;
/** Submissions one collection can hold. */
export const WORKSHOP_COLLECTION_ITEMS_MAX = 200;
/** Collections per page of `GET /collections`. */
export const WORKSHOP_COLLECTIONS_PAGE_SIZE = 24;
/** Featured collections shown in the "Featured" row. */
export const WORKSHOP_FEATURED_COLLECTIONS_MAX = 8;
export const WORKSHOP_COLLECTION_TITLE_MAX = 80;
export const WORKSHOP_COLLECTION_DESCRIPTION_MAX = 10_000;

/* ---------------------------------- votes --------------------------------- */

/** 1 = upvote, -1 = downvote, 0 = no vote. */
export type VoteValue = -1 | 0 | 1;

/** Vote and favourite state every submission card and detail page carries. */
export interface SubmissionSocial {
	downvotes: number;
	favouriteCount: number;
	myFavourite: boolean;
	myVote: VoteValue;
	/** Net score: upvotes minus downvotes. */
	score: number;
	upvotes: number;
}

/** `PUT /submissions/:id/vote { value }` → the new counts. */
export interface SetVoteResult {
	downvotes: number;
	myVote: VoteValue;
	score: number;
	upvotes: number;
}

/** `PUT /submissions/:id/favourite`, `PUT /collections/:id/favourite`. */
export interface SetFavouriteResult {
	favouriteCount: number;
	favourited: boolean;
}

/** `GET /favourites/submissions` (newest favourite first). */
export type FavouriteSubmissionList = PageResult<WorkshopListItem>;

/* ------------------------------- collections ------------------------------ */

export const COLLECTION_VISIBILITIES = ["public", "unlisted"] as const;
/** `unlisted`: reachable by link, never listed. */
export type CollectionVisibility = (typeof COLLECTION_VISIBILITIES)[number];

export const COLLECTION_SORTS = ["top", "new", "favourites"] as const;
export type CollectionSort = (typeof COLLECTION_SORTS)[number];

export interface CollectionCard {
	author: Author;
	/** The owner's cover image, or the thumbnail of the first item. */
	cover: string;
	createdAt: string;
	favouriteCount: number;
	featured: boolean;
	id: string;
	itemCount: number;
	myFavourite: boolean;
	/** Combined net score of the items (the "Top" sort). */
	score: number;
	/** Thumbnails of the first items that are still available (up to 4). */
	thumbnails: string[];
	title: string;
	updatedAt: string;
	visibility: CollectionVisibility;
}

/** `GET /collections`, `GET /favourites/collections`. */
export type CollectionList = PageResult<CollectionCard>;

/** `GET /collections/featured` (newest feature first, bounded). */
export interface FeaturedCollections {
	items: CollectionCard[];
}

export interface CollectionItem {
	addedAt: string;
	/**
	 * Deleted or closed submissions are hidden from visitors. The owner still
	 * gets the row (to remove it): `submission` is null for a deleted one.
	 */
	hidden: boolean;
	submission: WorkshopListItem | null;
	submissionId: string;
}

/** `GET /collections/:id`. */
export interface CollectionDetail {
	collection: CollectionCard & {
		/** The owner's own cover URL ("" = first item's thumbnail). */
		coverUrl: string;
		description: string;
		descriptionHtml: string;
	};
	/** Items the viewer does not get (deleted or closed submissions). */
	hiddenCount: number;
	items: CollectionItem[];
	permissions: {
		canEdit: boolean;
		canFeature: boolean;
		canTakeDown: boolean;
	};
}

/** `GET /collections/mine[?submission=]` (the "Add to collection" dialog). */
export interface MyCollection {
	/** Whether it already holds `?submission=` (false without the query). */
	contains: boolean;
	id: string;
	itemCount: number;
	title: string;
	visibility: CollectionVisibility;
}

export interface MyCollections {
	items: MyCollection[];
	/** `WORKSHOP_COLLECTIONS_MAX`. */
	max: number;
}

/** "In N collections" on a submission page: public ones, most favourited first. */
export interface SubmissionCollections {
	count: number;
	top: {
		author: Author;
		favouriteCount: number;
		id: string;
		itemCount: number;
		title: string;
	}[];
}

/** `POST /collections` body. */
export interface CollectionBody {
	/** http(s) image URL; "" uses the first item's thumbnail. */
	cover?: string;
	/** Markdown. */
	description?: string;
	title: string;
	visibility?: CollectionVisibility;
}

/** `PATCH /collections/:id` body: what is left out stays as it is. */
export type CollectionEditBody = Partial<CollectionBody>;

/** `PUT /collections/:id/items/:submissionId`, `DELETE …`, `PUT …/order`. */
export interface CollectionItemsResult {
	itemCount: number;
}

/** `PUT /collections/:id/featured`. */
export interface CollectionFeaturedResult {
	featured: boolean;
}

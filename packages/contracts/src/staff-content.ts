/**
 * Staff console contracts for what players write: activity posts, their
 * comments, profile wall comments (`/api/social/staff/*`) and forum threads,
 * replies and categories (`/api/forum/staff/*`). Types, the filter and sort
 * values, and which sorts apply where. No zod.
 */
import type { CategoryLite, ForumCategoryDto } from "./forum";
import type { PageResult } from "./pagination";

/** Site role of a person in a staff list. */
export type StaffContentRole = "user" | "mod" | "admin" | "root";

/** A person named in a staff row (the remover, the wall owner). */
export interface StaffPersonRef {
	id: string;
	name: string;
}

/** The author of a piece of content, as staff see them. */
export interface StaffContentAuthor extends StaffPersonRef {
	avatar: string;
	role: StaffContentRole;
	steamId: string;
}

/** `deleted` 0 / 1 / 2 of the models, spelled out. */
export type StaffContentState =
	"visible" | "removedByAuthor" | "removedByStaff";

/**
 * What the viewer may do with a row (the server applies the same rules
 * again). False for the viewer's own content and for content of staff with
 * an equal or higher role; `restore` only for what staff removed.
 */
export interface StaffRowActions {
	remove: boolean;
	restore: boolean;
}

/** Who removed something, when and why (all null while it is visible). */
export interface StaffRemovalFields {
	can: StaffRowActions;
	/** Reason given in the staff console; null for older removals. */
	removalReason: string | null;
	/** Null for removals made before the date was recorded. */
	removedAt: string | null;
	removedBy: StaffPersonRef | null;
	state: StaffContentState;
}

/* --------------------------------- posts ---------------------------------- */

export const STAFF_CONTENT_KINDS = ["post", "comment", "wall"] as const;
export type StaffContentKind = (typeof STAFF_CONTENT_KINDS)[number];

export const STAFF_CONTENT_STATES = ["visible", "removed", "all"] as const;
export type StaffContentStateFilter = (typeof STAFF_CONTENT_STATES)[number];

/**
 * Orders of the posts manager. `liked` needs likes (not profile comments),
 * `comments` is for posts, `removed` (most recently removed first) for the
 * removed state: see `staffContentSorts`.
 */
export const STAFF_CONTENT_SORTS = [
	"newest",
	"oldest",
	"liked",
	"comments",
	"removed",
] as const;
export type StaffContentSort = (typeof STAFF_CONTENT_SORTS)[number];

/** The orders that apply to a kind and a state, in menu order. */
export function staffContentSorts(
	kind: StaffContentKind,
	state: StaffContentStateFilter
): StaffContentSort[] {
	const sorts: StaffContentSort[] = ["newest", "oldest"];
	if (kind !== "wall") {
		sorts.push("liked");
	}
	if (kind === "post") {
		sorts.push("comments");
	}
	if (state === "removed") {
		sorts.push("removed");
	}
	return sorts;
}

export interface StaffContentRow extends StaffRemovalFields {
	/** Null for system posts (made by the site). */
	author: StaffContentAuthor | null;
	/** Visible comments of a post; 0 for comments. */
	commentCount: number;
	createdAt: string;
	editedAt: string | null;
	/** Where to see it on the site: the post, the parent post, or the wall owner's profile. */
	href: string;
	id: string;
	kind: StaffContentKind;
	likeCount: number;
	/** Raw text as written (Markdown source). Render as plain text. */
	message: string;
	/** A post made by the site (news, patch notes, casino results). */
	system: boolean;
	/** Wall owner (wall comments) or the parent post's author (comments). */
	target: StaffPersonRef | null;
}

/** `GET /api/social/staff/content`. */
export interface StaffContentPage extends PageResult<StaffContentRow> {
	/** Counts for the state chips, with the same kind, search and author. */
	counts: { removed: number; visible: number };
	/** The player the `author` filter matched (null: no filter or nobody). */
	filterAuthor: StaffPersonRef | null;
	/**
	 * Set when the text search only covers recent content (comments without a
	 * text index): the number of days searched.
	 */
	searchWindowDays: number | null;
}

/* --------------------------------- forum ---------------------------------- */

export const STAFF_THREAD_STATES = [
	"all",
	"pinned",
	"locked",
	"archived",
	"removed",
] as const;
export type StaffThreadStateFilter = (typeof STAFF_THREAD_STATES)[number];

/** Orders of the thread list: last activity (default), newest, most replies, most views. */
export const STAFF_THREAD_SORTS = [
	"activity",
	"newest",
	"replies",
	"views",
] as const;
export type StaffThreadSort = (typeof STAFF_THREAD_SORTS)[number];

/** Orders of the reply list. */
export const STAFF_REPLY_SORTS = ["newest", "oldest"] as const;
export type StaffReplySort = (typeof STAFF_REPLY_SORTS)[number];

export interface StaffThreadRow extends StaffRemovalFields {
	/** When it was archived (#451); null while active. */
	archivedAt: string | null;
	author: StaffContentAuthor;
	categories: CategoryLite[];
	commentCount: number;
	createdAt: string;
	href: string;
	id: string;
	lastActivityAt: string;
	locked: boolean;
	pinned: boolean;
	title: string;
	viewCount: number;
}

/** `GET /api/forum/staff/threads`. */
export interface StaffThreadPage extends PageResult<StaffThreadRow> {
	/** `all` counts threads that are not removed. */
	counts: {
		all: number;
		archived: number;
		locked: number;
		pinned: number;
		removed: number;
	};
	/** The player the `author` filter matched (null: no filter or nobody). */
	filterAuthor: StaffPersonRef | null;
}

/** `GET /api/forum/staff/threads/:id`: also answers for removed threads. */
export interface StaffThreadDetail extends StaffThreadRow {
	editedAt: string | null;
	hasPoll: boolean;
	/** Raw text as written (Markdown source). Render as plain text. */
	message: string;
	reactionCount: number;
}

export interface StaffReplyRow extends StaffRemovalFields {
	author: StaffContentAuthor;
	createdAt: string;
	href: string;
	id: string;
	likeCount: number;
	/** Raw text as written (Markdown source). Render as plain text. */
	message: string;
	/** True for a reply to another comment (one level). */
	nested: boolean;
	thread: { id: string; title: string };
}

/** `GET /api/forum/staff/replies`. */
export interface StaffReplyPage extends PageResult<StaffReplyRow> {
	counts: { removed: number; visible: number };
	filterAuthor: StaffPersonRef | null;
	searchWindowDays: number | null;
}

export interface StaffForumCategory extends ForumCategoryDto {
	/** Threads that carry the category, removed ones included. */
	threadCount: number;
}

/** `GET /api/forum/staff/categories`. */
export interface StaffForumCategoryList {
	items: StaffForumCategory[];
}

/** `PATCH /api/forum/staff/threads/:id` body. */
export interface StaffThreadPatch {
	/** Archive (true) or bring back (false) the thread (#451). */
	archived?: boolean;
	locked?: boolean;
	pinned?: boolean;
	tagIds?: string[];
}

/** `POST /api/forum/staff/categories/reorder`. */
export interface StaffCategoryOrderResult {
	ids: string[];
}

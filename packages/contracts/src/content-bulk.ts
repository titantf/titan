// Staff bulk actions on activity posts, feed comments and profile comments
// (#1214): POST /api/social/staff/content/bulk (server:
// apps/server/src/services/social/staff-bulk.ts). Zod-free: the posts
// manager imports these into client components.
import type { ForumBulkSkip } from "./forum-bulk";
import type {
	StaffContentKind,
	StaffContentStateFilter,
} from "./staff-content";

/** What staff can do to many rows at once; pin and unpin are for posts only. */
export const CONTENT_BULK_ACTIONS = [
	"pin",
	"unpin",
	"remove",
	"restore",
] as const;
export type ContentBulkAction = (typeof CONTENT_BULK_ACTIONS)[number];

/** Actions that ask for a reason (saved in the staff log). */
export const CONTENT_BULK_REASON_ACTIONS = ["remove", "restore"] as const;

/** Most rows one bulk action may touch. */
export const CONTENT_BULK_MAX = 200;

/** The list filter "select all matching" stands for. */
export interface ContentBulkFilter {
	author?: string;
	/** Days in `timezone`, YYYY-MM-DD. */
	from?: string;
	q?: string;
	state: StaffContentStateFilter;
	/** Zone of the days; UTC without one. */
	timezone?: string;
	to?: string;
}

/** Which rows: picked ids, or every row the filter matches. */
export type ContentBulkTarget =
	| { filter?: never; ids: string[] }
	| { filter: ContentBulkFilter; ids?: never };

export type ContentBulkInput = ContentBulkTarget & {
	action: ContentBulkAction;
	kind: StaffContentKind;
	/** remove and restore. */
	reason?: string;
};

export interface ContentBulkResult {
	/** Ids the action changed (one staff log row each). */
	changed: string[];
	/** Rows left as they were, with the reason. */
	skipped: ForumBulkSkip[];
}

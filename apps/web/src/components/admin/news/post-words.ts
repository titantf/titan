// Words for blog posts and patch notes in the staff news manager. Pure, so
// what a confirm dialog promises is unit-tested.
import type {
	StaffPostKind,
	StaffPostRow,
} from "@hype/contracts/staff-events-news";

export const postsKey = (kind: StaffPostKind) =>
	["admin", "news", kind] as const;

/** "blog post" / "patch note". */
export const postNoun = (kind: StaffPostKind): string =>
	kind === "blog" ? "blog post" : "patch note";

/** What staff call the row: its title, or "Patch 2.5" for patch notes. */
export const postName = (
	row: Pick<StaffPostRow, "number" | "title">
): string => (row.number ? `Patch ${row.number}` : row.title || "Untitled");

/** The editor page of a row (`/blog/:id/edit`, `/patches/:number/edit`). */
export const postEditHref = (
	kind: StaffPostKind,
	row: Pick<StaffPostRow, "id" | "number">
): string =>
	kind === "blog"
		? `/blog/${row.id}/edit`
		: `/patches/${encodeURIComponent(row.number ?? "")}/edit`;

/** The `…/state` route of a row. */
export const postStatePath = (
	kind: StaffPostKind,
	row: Pick<StaffPostRow, "id" | "number">
): string =>
	kind === "blog"
		? `/api/social/staff/blog/${row.id}/state`
		: `/api/social/staff/patches/${encodeURIComponent(row.number ?? "")}/state`;

/** What players will see when a draft is published (said before the confirm). */
export function publishEffect(
	row: Pick<StaffPostRow, "announced" | "publishedBefore">
): string {
	if (!row.publishedBefore) {
		return "Publishing posts it to the activity feed and announces it. Players can read it right away.";
	}
	const again =
		"Players can read it again and its date becomes today. It is already in the activity feed, so nothing new is posted there.";
	return row.announced
		? `${again} It was announced before and is not announced again.`
		: again;
}

export const UNPUBLISH_EFFECT =
	"Players can no longer open it and it leaves the public list. The text, the views and the likes are kept, and you can publish it again. There is no delete: this is how a post is taken down.";

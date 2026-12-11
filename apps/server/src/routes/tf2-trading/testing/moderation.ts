// Shared by the moderation route suites: the moderators' requests and the
// reads that check their effect, all over HTTP.
import type { CommentPage } from "@hype/contracts/tf2-trading/comments";
import type { Listing } from "@hype/contracts/tf2-trading/listing";
import type { ReportPage } from "@hype/contracts/tf2-trading/moderation";
import type { SessionUser } from "./kit";
import { call, ok, postComment, postListing, postPath } from "./kit";

export const UNKNOWN_ID = "0123456789abcdef01234567";
export const TARGETS = ["posts", "comments"] as const;
export type Target = (typeof TARGETS)[number];

export const setVisibility = (
	user: SessionUser | null,
	target: Target,
	id: string,
	body: unknown = { hidden: true, reason: "Spam" }
) => call("PUT", `/moderation/${target}/${id}/visibility`, user, { body });

export const removeComment = (
	user: SessionUser | null,
	id: string,
	body: unknown = { reason: "Scam link" }
) => call("POST", `/moderation/comments/${id}/delete`, user, { body });

/** The queue (100 rows) as `moderator` reads it, narrowed to one reporter's reports. */
export async function reportsBy(
	moderator: SessionUser,
	reporter: SessionUser,
	query = ""
): Promise<ReportPage["items"]> {
	const res = await call(
		"GET",
		`/moderation/reports?limit=100${query}`,
		moderator
	);
	const page = await ok<ReportPage>(res);
	return page.items.filter((report) => report.reporterId === reporter.id);
}

export const threadOf = async (
	post: { id: string },
	reader: SessionUser | null = null
): Promise<CommentPage["items"]> =>
	(
		await ok<CommentPage>(
			await call("GET", `${postPath(post)}/comments`, reader)
		)
	).items;

export const listingOf = async (
	post: { id: string },
	reader: SessionUser | null = null
): Promise<Listing> => ok<Listing>(await call("GET", postPath(post), reader));

/** A listing by `owner` with one comment by `author` under it. */
export async function listingWithComment(
	owner: SessionUser,
	author: SessionUser
) {
	const listing = await postListing(owner);
	const comment = await postComment(author, listing);
	return { comment, listing };
}

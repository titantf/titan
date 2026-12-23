/*
 * One reply of a thread on its own page (#224): what it answers and what is
 * below it. The API sends every reply under a top-level comment in one flat
 * list, oldest first; `inReplyTo` says which reply each one answers. Plain
 * functions (unit-tested).
 */
import type { CommentItem } from "./types";

/** Top-level comments and all their replies in one list. */
export const flatReplies = (items: readonly CommentItem[]): CommentItem[] =>
	items.flatMap((comment) => [comment, ...comment.replies]);

export interface ReplyView {
	/** What it answers, from the top down. No `comment`: that one is gone. */
	ancestors: { comment?: CommentItem; id: string }[];
	/** Everything below it, at any depth, oldest first. */
	below: CommentItem[];
	main: CommentItem;
}

/** The view of reply `id`, or null when it is not in the list. */
export function replyView(
	items: readonly CommentItem[],
	id: string
): ReplyView | null {
	const all = flatReplies(items);
	const byId = new Map(all.map((comment) => [comment.id, comment]));
	const main = byId.get(id);
	if (!main) {
		return null;
	}
	const ancestors: ReplyView["ancestors"] = [];
	// The set only stops a bad loop.
	const seen = new Set([id]);
	let next = main.inReplyTo ?? main.parentId;
	while (next && !seen.has(next)) {
		seen.add(next);
		const comment = byId.get(next);
		ancestors.unshift(comment ? { comment, id: next } : { id: next });
		// Gone: what that one answered is not known, so the top comment is next.
		next = comment ? (comment.inReplyTo ?? comment.parentId) : main.parentId;
	}
	const under = new Set([id]);
	const below = all.filter((comment) => {
		const answered = byId.has(comment.inReplyTo ?? "")
			? comment.inReplyTo
			: comment.parentId;
		if (comment.id === id || !(answered && under.has(answered))) {
			return false;
		}
		under.add(comment.id);
		return true;
	});
	return { ancestors, below, main };
}

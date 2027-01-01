// Forum helpers for the thread, reply and new-thread screens: the order of
// replies, draft checks, tag picks and the daily-reward toast.
// Platform-free (bun-tested).
import type {
	DailyReward,
	ForumComment,
	ForumCommentList,
} from "@hype/contracts/forum";

/** Tags a thread may carry (server: FORUM_MAX_TAGS). */
export const FORUM_MAX_TAGS = 3;
/** Server limits (routes/forum.ts): longer text is cut, so typing stops there. */
export const THREAD_TITLE_MAX = 200;
export const THREAD_MESSAGE_MAX = 30_000;
export const COMMENT_MAX = 10_000;
/** Top-level comments on one page, oldest first (the server's most). */
export const COMMENTS_PER_PAGE = 100;

/** Toast for the daily forum reward paid with a post, or null on cooldown. */
export function rewardMessage(
	reward: DailyReward | null | undefined
): string | null {
	if (!reward || reward.gems <= 0) {
		return null;
	}
	const what = {
		forumComment: "commenting on a forum thread",
		forumReact: "reacting on the forum",
		forumThread: "creating a forum thread",
	}[reward.kind];
	return `You have collected ${reward.gems} gems for ${what}.`;
}

/** What still stops a new thread from being posted (null when it can go). */
export function threadDraftError(draft: {
	message: string;
	title: string;
}): string | null {
	if (!draft.title.trim()) {
		return "Enter a title.";
	}
	return draft.message.trim() ? null : "Write the thread content.";
}

/**
 * The picked tags without those of categories that were deleted since the
 * draft was saved: the server refuses the whole thread for one of them.
 */
export const knownTags = (
	ids: readonly string[],
	categories: readonly { id: string }[] | undefined
): string[] =>
	categories
		? ids.filter((id) => categories.some((category) => category.id === id))
		: [...ids];

/** Adds or removes a tag; unchanged when FORUM_MAX_TAGS are picked already. */
export function toggleTag(ids: readonly string[], id: string): string[] {
	if (ids.includes(id)) {
		return ids.filter((v) => v !== id);
	}
	return ids.length < FORUM_MAX_TAGS ? [...ids, id] : [...ids];
}

/** The feed with the pinned threads on top, each once; empty while it loads. */
export function pinnedFirst<T extends { id: string }>(
	pinned: readonly T[] | undefined,
	feed: readonly T[]
): T[] {
	if (feed.length === 0) {
		return [];
	}
	const ids = new Set(pinned?.map(({ id }) => id));
	return [...(pinned ?? []), ...feed.filter(({ id }) => !ids.has(id))];
}

/**
 * What a deleted thread shows in place of itself, in the website's words; null
 * while it is there. The server still answers it, without its title and text.
 */
export function deletedThreadNote(deleted: number | undefined): string | null {
	if (!deleted) {
		return null;
	}
	return deleted === 1
		? "The author has deleted this thread."
		: "This thread was deleted by an administrator.";
}

/** Whether a poll takes no more votes: it can end while its thread is open. */
export const pollEnded = (
	poll: { expired: boolean; expiresAt: string | null },
	now: number
): boolean =>
	poll.expired ||
	(poll.expiresAt !== null && Date.parse(poll.expiresAt) <= now);

/**
 * Whether a new top-level comment is past the first page of the whole thread,
 * asked while one conversation shows. The pages hold top-level comments, so
 * the thread's reply count (every depth) does not say it.
 */
export const postedOffPage = (
	conversation: Pick<ForumCommentList, "topLevel"> | undefined
): boolean => (conversation?.topLevel ?? 0) >= COMMENTS_PER_PAGE;

/** One comment on the thread screen, with how deep it is nested. */
export interface ForumRow {
	comment: ForumComment;
	depth: number;
	id: string;
}

/**
 * The loaded comments as one flat list, each reply under the one it answers
 * (`inReplyTo`, at any depth). A reply whose answered one is not loaded, or
 * was removed, sits under its top-level comment.
 */
export function forumRows(items: readonly ForumComment[]): ForumRow[] {
	const rows: ForumRow[] = [];
	for (const top of items) {
		const byParent = new Map<string, ForumComment[]>();
		const before = new Set([top.id]);
		// Oldest first, so an answered reply always comes before its answers.
		for (const reply of top.replies) {
			const parent =
				reply.inReplyTo && before.has(reply.inReplyTo)
					? reply.inReplyTo
					: top.id;
			byParent.set(parent, [...(byParent.get(parent) ?? []), reply]);
			before.add(reply.id);
		}
		const add = (comment: ForumComment, depth: number) => {
			rows.push({ comment, depth, id: comment.id });
			for (const reply of byParent.get(comment.id) ?? []) {
				add(reply, depth + 1);
			}
		};
		add(top, 0);
	}
	return rows;
}

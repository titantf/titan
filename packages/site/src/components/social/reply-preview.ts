/*
 * The conversation shown under a comment (#1416, as on X): a chain of at most
 * two replies, each answering the one above it, then "Show N more replies",
 * which opens the page they are on. Plain functions (unit-tested).
 */
import { parentId } from "./comment-threads";
import type { FeedComment } from "./types";

/** Replies shown under a comment before the link to the rest. */
export const PREVIEW_REPLIES = 2;

export const moreRepliesLabel = (n: number) =>
	`Show ${n} more ${n === 1 ? "reply" : "replies"}`;

export interface ReplyPreview {
	/** Held replies in the conversation: they always show (#788). */
	held: FeedComment[];
	/** Replies that are not shown. */
	more: number;
	/** The comment whose page has all of those. */
	openId: string;
	/** The chain: the first answers the comment, the next one that reply. */
	shown: FeedComment[];
}

/** Ids from `reply` up to (not with) the comment `topId`. */
function pathTo(
	reply: FeedComment | undefined,
	byId: ReadonlyMap<string, FeedComment>,
	topId: string
): Set<string> {
	const path = new Set<string>();
	let current = reply;
	while (current && current.id !== topId && !path.has(current.id)) {
		path.add(current.id);
		current = byId.get(parentId(current) ?? "");
	}
	return path;
}

/**
 * Which replies show under `comment`. The chain leads to the viewer's own new
 * reply or the linked one, however deep it is; else it follows the post
 * author's answers, else the first ones.
 */
export function previewReplies({
	authorId,
	comment,
	linked = "",
	mine,
	replies,
}: {
	/** Who wrote the post. */
	authorId?: string;
	comment: FeedComment;
	/** The id in the address (#comment-<id>), if any. */
	linked?: string;
	/** The viewer's replies written on this visit. */
	mine: ReadonlySet<string>;
	/** Everything below the comment, oldest first. */
	replies: readonly FeedComment[];
}): ReplyPreview {
	const held = replies.filter((r) => r.awaitingApproval);
	const open = replies.filter((r) => !r.awaitingApproval);
	const byId = new Map(open.map((r) => [r.id, r]));
	const below = new Map<string, FeedComment[]>();
	for (const reply of open) {
		const parent = parentId(reply) ?? "";
		// What it answers is gone: it sits right under the comment.
		const under = byId.has(parent) ? parent : comment.id;
		below.set(under, [...(below.get(under) ?? []), reply]);
	}
	const path = pathTo(
		open.findLast((r) => mine.has(r.id)) ??
			open.find((r) => linked === `comment-${r.id}`),
		byId,
		comment.id
	);
	const shown: FeedComment[] = [];
	const seen = new Set<string>();
	let at = comment.id;
	for (;;) {
		const next = below.get(at) ?? [];
		const pick =
			next.find((r) => path.has(r.id)) ??
			next.find((r) => r.author.id === authorId) ??
			next[0];
		const full = shown.length >= PREVIEW_REPLIES && !path.has(pick?.id ?? "");
		if (!pick || full || seen.has(pick.id)) {
			break;
		}
		seen.add(pick.id);
		shown.push(pick);
		at = pick.id;
	}
	const more = open.length - shown.length;
	return { held, more, openId: pageOfRest(comment, shown, below, more), shown };
}

/** The lowest comment of the chain that every hidden reply is below. */
function pageOfRest(
	comment: FeedComment,
	shown: readonly FeedComment[],
	below: ReadonlyMap<string, FeedComment[]>,
	more: number
): string {
	for (let i = shown.length - 1; i >= 0; i -= 1) {
		const id = shown[i]?.id ?? "";
		if (countBelow(id, below) - (shown.length - 1 - i) === more) {
			return id;
		}
	}
	return comment.id;
}

function countBelow(
	id: string,
	below: ReadonlyMap<string, FeedComment[]>
): number {
	const queue = [id];
	const seen = new Set(queue);
	for (const at of queue) {
		for (const reply of below.get(at) ?? []) {
			if (!seen.has(reply.id)) {
				seen.add(reply.id);
				queue.push(reply.id);
			}
		}
	}
	return seen.size - 1;
}

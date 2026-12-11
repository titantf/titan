/*
 * Comment threads, Instagram style: replies sit one level deep under the
 * comment they answer, folded behind "View N more replies". A reply starts
 * with an @mention of who it answers. Plain functions (unit-tested).
 */
import type { Me } from "@/lib/types";
import type { AuthorSummary, FeedComment, Role } from "./types";

export interface CommentThread {
	comment: FeedComment;
	/** Oldest first. */
	replies: FeedComment[];
}

/**
 * Top-level comments in their order, each with its replies. A reply whose
 * comment is gone (deleted) shows on its own, where it was written.
 */
export function groupThreads(items: FeedComment[]): CommentThread[] {
	const byId = new Map(items.map((c) => [c.id, c]));
	const rootOf = (c: FeedComment): string => {
		let current = c;
		// Replies are one level deep; the guard only stops a bad loop.
		for (let hops = 0; hops < 4; hops += 1) {
			const parent = current.replyTo ? byId.get(current.replyTo) : undefined;
			if (!parent) {
				return current.id;
			}
			current = parent;
		}
		return current.id;
	};
	const threads = new Map<string, CommentThread>();
	const order: CommentThread[] = [];
	for (const c of items) {
		const thread = threads.get(rootOf(c));
		if (thread && thread.comment.id !== c.id) {
			thread.replies.push(c);
			continue;
		}
		const own: CommentThread = { comment: c, replies: [] };
		threads.set(c.id, own);
		order.push(own);
	}
	return order;
}

/**
 * The mention a reply to `author` starts with: "@username ". Empty for a
 * player without a username: the server links @username and legacy ids
 * only, so an @steamId would publish as a bare number.
 */
export const mentionOf = (author: AuthorSummary) =>
	author.username ? `@${author.username} ` : "";

/** Who a reply answers, for "Replying to …": @username, else the name. */
export const replyLabel = (author: AuthorSummary) =>
	author.username ? `@${author.username}` : author.name;

/**
 * The draft when a reply starts: the mention of who it answers first
 * (replacing the mention of an earlier reply target), the text kept.
 * `mention` is empty for a reply to your own comment.
 */
export function startReply(
	draft: string,
	previous: string,
	mention: string
): string {
	const rest =
		previous && draft.startsWith(previous)
			? draft.slice(previous.length)
			: draft;
	if (mention && rest.startsWith(mention)) {
		return rest;
	}
	return `${mention}${rest}`;
}

/** The draft when the reply is called off: without its leading mention. */
export const stopReply = (draft: string, mention: string): string =>
	mention && draft.startsWith(mention) ? draft.slice(mention.length) : draft;

const PENDING = "pending-";

/** A comment shown before the server has saved it. */
export const isPendingComment = (c: FeedComment) => c.id.startsWith(PENDING);

const ROLES: readonly Role[] = ["user", "mod", "admin", "root"];

/**
 * The viewer as a comment author, for a comment that is still being sent:
 * as on one of their comments already in the list, else from their profile.
 */
export function viewerAuthor(me: Me, items: FeedComment[]): AuthorSummary {
	const known = items.find(
		(c) => c.author.id === me.user.id && !isPendingComment(c)
	);
	if (known) {
		return known.author;
	}
	const { profile, user } = me;
	return {
		avatar: profile?.avatar || user.image || "",
		badge: null,
		id: user.id,
		legacyId: profile?.legacyId ?? null,
		level: me.level,
		name: profile?.name || user.name,
		nameColor: profile?.nameColor ?? "",
		plus: me.plus,
		role: ROLES.find((r) => r === user.role) ?? "user",
		steamId: profile?.steamId ?? user.steamId ?? "",
		username: profile?.username ?? null,
	};
}

let pendingSeq = 0;

/** The stand-in for a comment while it is being sent. */
export function pendingComment({
	author,
	message,
	postId,
	replyTo,
}: {
	author: AuthorSummary;
	message: string;
	postId: string;
	replyTo: string | null;
}): FeedComment {
	pendingSeq += 1;
	return {
		author,
		byPostAuthor: false,
		canDelete: false,
		canReport: false,
		createdAt: new Date().toISOString(),
		html: "",
		id: `${PENDING}${pendingSeq}`,
		likeCount: 0,
		liked: false,
		likedByPostAuthor: false,
		message,
		postId,
		replyTo,
	};
}

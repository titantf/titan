/*
 * Comment threads (#1416): a comment is a post and may be answered at any
 * depth. A list shows each direct reply with everything below it kept
 * together; how much of that shows is reply-preview.ts. A reply starts with an
 * @mention of who it answers. Plain functions (unit-tested).
 */
import { plainPlayerName } from "@hype/contracts/colour-codes";
import { isSteamId64, mentionToken } from "@hype/contracts/mentions";

import { roleOf } from "@/lib/staff-role";
import type { Me } from "@/lib/types";
import type { AuthorSummary, FeedComment, Role } from "./types";

export interface CommentThread {
	comment: FeedComment;
	/** Everything below it, at any depth, oldest first. */
	replies: FeedComment[];
}

/**
 * The comment this one answers, null for the post itself. Answers from before
 * #1416 only name the top-level comment they are under.
 */
export const parentId = (c: FeedComment): string | null =>
	c.inReplyTo ?? c.replyTo ?? null;

/** The comment in the list that `c` sits right under, if any. */
function parentIn(
	c: FeedComment,
	byId: ReadonlyMap<string, FeedComment>
): FeedComment | undefined {
	// What it answers may be gone: then under the top-level comment.
	return byId.get(c.inReplyTo ?? "") ?? byId.get(c.replyTo ?? "");
}

/**
 * The top of the list in its order, each with what is below it. A reply whose
 * comments are gone (deleted), or that answers the comment whose page this is,
 * is at the top itself.
 */
export function groupThreads(items: FeedComment[]): CommentThread[] {
	const byId = new Map(items.map((c) => [c.id, c]));
	const threads = new Map<string, CommentThread>();
	const below: [string, FeedComment][] = [];
	for (const c of items) {
		let top = c;
		// The set only stops a bad loop.
		const seen = new Set([c.id]);
		let above = parentIn(c, byId);
		while (above && !seen.has(above.id)) {
			seen.add(above.id);
			top = above;
			above = parentIn(above, byId);
		}
		if (top === c) {
			threads.set(c.id, { comment: c, replies: [] });
		} else {
			below.push([top.id, c]);
		}
	}
	for (const [topId, c] of below) {
		threads.get(topId)?.replies.push(c);
	}
	return [...threads.values()];
}

/** How many replies are right under each comment (held ones do not count). */
export function countReplies(items: FeedComment[]): Map<string, number> {
	const counts = new Map<string, number>();
	for (const c of items) {
		const parent = c.awaitingApproval ? null : parentId(c);
		if (parent) {
			counts.set(parent, (counts.get(parent) ?? 0) + 1);
		}
	}
	return counts;
}

/**
 * The mention a reply to `author` starts with: their account's stored
 * mention (#770), which shows their current name and works without a
 * username. "@username " only for an author with no account id.
 */
export function mentionOf(author: AuthorSummary): string {
	if (isSteamId64(author.steamId)) {
		return `${mentionToken(author.name, author.steamId)} `;
	}
	return author.username ? `@${author.username} ` : "";
}

/** Who a reply answers, for "Replying to …": @username, else the name. */
export const replyLabel = (author: AuthorSummary) =>
	author.username ? `@${author.username}` : plainPlayerName(author.name);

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
		rebirths: me.rebirths,
		role: ROLES.find((r) => r === roleOf(me)) ?? "user",
		steamId: profile?.steamId ?? user.steamId ?? "",
		username: profile?.username ?? null,
	};
}

let pendingSeq = 0;

/** The stand-in for a comment while it is being sent. */
export function pendingComment({
	author,
	inReplyTo = null,
	message,
	postId,
	replyTo,
}: {
	author: AuthorSummary;
	/** What it answers, at any depth. */
	inReplyTo?: string | null;
	message: string;
	postId: string;
	/** The top-level comment it is under. */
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
		inReplyTo,
		likeCount: 0,
		liked: false,
		likedByPostAuthor: false,
		message,
		postId,
		replyTo,
	};
}

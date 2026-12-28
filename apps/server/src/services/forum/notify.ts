// Forum notifications (legacy sender_name "Titan.TF Forum", sender_id "BOT")
// and the forum's posts in Discord.
import { ForumThreadPrefModel, NotificationModel } from "@hype/db";
import { toPlainText } from "../../lib/sanitize";
import { cardMessage } from "../discord-feeds/card";
import { postInBackground } from "../discord-feeds/post";
import { discordText } from "../discord-feeds/text";
import { type ClientSession, type ObjectId, Types } from "./mongo";
import { withoutQuotes } from "./quoted";

type IdLike = string | ObjectId;

export type ForumNotificationType =
	| "forum.award"
	| "forum.category.thread"
	| "forum.comment"
	| "forum.comment.like"
	| "forum.mention"
	| "forum.poll.new"
	| "forum.poll.result"
	| "forum.reaction"
	| "forum.reply";

export interface ForumNotificationInput {
	commentId?: IdLike;
	message: string;
	/** False: the bell only, no push (default: also a push). */
	push?: boolean;
	recipientId: IdLike;
	senderId?: IdLike;
	threadId: IdLike;
	title: string;
	type: ForumNotificationType;
}

export const threadHref = (threadId: IdLike, commentId?: IdLike) =>
	`/forum/thread/${String(threadId)}${commentId ? `#comment-${String(commentId)}` : ""}`;

/**
 * Plain text of at most `max` characters, ending in "…" when cut: what its
 * author wrote, without the message they quote (#4218).
 */
export function quote(md: string, max = 100): string {
	const text = toPlainText(withoutQuotes(md)) || toPlainText(md);
	return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

const muteKey = (threadId: IdLike, userId: IdLike) =>
	`${String(threadId)}:${String(userId)}`;

/** Which of these recipients muted the thread they would hear about (#1232). */
async function mutedKeys(
	inputs: readonly ForumNotificationInput[],
	session?: ClientSession | null
): Promise<Set<string>> {
	if (inputs.length === 0) {
		return new Set();
	}
	const ids = (values: IdLike[]) =>
		[...new Set(values.map(String))].map((id) => new Types.ObjectId(id));
	const rows = await ForumThreadPrefModel.find({
		level: "muted",
		threadId: { $in: ids(inputs.map((n) => n.threadId)) },
		userId: { $in: ids(inputs.map((n) => n.recipientId)) },
	})
		.select({ threadId: 1, userId: 1 })
		.session(session ?? null)
		.lean();
	return new Set(rows.map((row) => muteKey(row.threadId, row.userId)));
}

/**
 * Every notification of the forum goes through here, so a muted thread sends
 * nothing: no reply to you, mention, like or reaction either (#1232).
 */
export async function notifyForum(
	inputs: ForumNotificationInput[],
	session?: ClientSession | null
): Promise<void> {
	const toOthers = inputs.filter(
		(n) => !n.senderId || String(n.senderId) !== String(n.recipientId)
	);
	const muted = await mutedKeys(toOthers, session);
	const docs = toOthers
		.filter((n) => !muted.has(muteKey(n.threadId, n.recipientId)))
		.map((n) => ({
			category: "forum" as const,
			message: n.message,
			payload: {
				commentId: n.commentId ? String(n.commentId) : undefined,
				href: threadHref(n.threadId, n.commentId),
				threadId: String(n.threadId),
			},
			push: n.push ?? true,
			recipientId: n.recipientId,
			senderId: n.senderId,
			title: n.title,
			type: n.type,
		}));
	if (docs.length > 0) {
		await NotificationModel.insertMany(docs, { session: session ?? undefined });
	}
}

/** A new thread, or a reply, in the forum's Discord channel (if one is set). */
export function postThreadToDiscord(thread: {
	authorName: string;
	id: IdLike;
	message: string;
	title: string;
}): void {
	postInBackground(
		"forum",
		`thread:${String(thread.id)}`,
		cardMessage({
			author: "New forum thread",
			description: discordText(quote(thread.message, 300), 600),
			footer: `by ${thread.authorName}`,
			title: discordText(thread.title, 256),
			url: threadHref(thread.id),
		})
	);
}

export function postReplyToDiscord(reply: {
	authorName: string;
	commentId: IdLike;
	content: string;
	threadId: IdLike;
	threadTitle: string;
}): void {
	postInBackground(
		"forum",
		`comment:${String(reply.commentId)}`,
		cardMessage({
			author: "New forum reply",
			description: discordText(quote(reply.content, 300), 600),
			footer: `by ${reply.authorName}`,
			title: discordText(reply.threadTitle, 256),
			url: threadHref(reply.threadId, reply.commentId),
		})
	);
}

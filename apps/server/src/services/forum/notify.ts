// Forum notifications (legacy sender_name "Titan.TF Forum", sender_id "BOT")
// and the optional Discord relay (legacy hard-coded webhook URLs).
import { NotificationModel } from "@hype/db";

import { ENV } from "../../env.server";
import { toPlainText } from "../../lib/sanitize";
import { absoluteSiteUrl } from "../../lib/site";
import { postJsonWebhook } from "../../lib/webhook";
import type { ClientSession, ObjectId } from "./mongo";

type IdLike = string | ObjectId;

export type ForumNotificationType =
	| "forum.comment"
	| "forum.comment.like"
	| "forum.mention"
	| "forum.reaction"
	| "forum.reply";

export interface ForumNotificationInput {
	commentId?: IdLike;
	message: string;
	recipientId: IdLike;
	senderId?: IdLike;
	threadId: IdLike;
	title: string;
	type: ForumNotificationType;
}

export const threadHref = (threadId: IdLike, commentId?: IdLike) =>
	`/forum/thread/${String(threadId)}${commentId ? `#comment-${String(commentId)}` : ""}`;

/** Plain-text quote of at most `max` characters, ending in "…" when cut. */
export function quote(md: string, max = 100): string {
	const text = toPlainText(md);
	return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

export async function notifyForum(
	inputs: ForumNotificationInput[],
	session?: ClientSession | null
): Promise<void> {
	const docs = inputs
		.filter((n) => !n.senderId || String(n.senderId) !== String(n.recipientId))
		.map((n) => ({
			category: "forum" as const,
			message: n.message,
			payload: {
				commentId: n.commentId ? String(n.commentId) : undefined,
				href: threadHref(n.threadId, n.commentId),
				threadId: String(n.threadId),
			},
			recipientId: n.recipientId,
			senderId: n.senderId,
			title: n.title,
			type: n.type,
		}));
	if (docs.length > 0) {
		await NotificationModel.insertMany(docs, { session: session ?? undefined });
	}
}

/**
 * Relay to Discord when `DISCORD_FORUM_WEBHOOK_URL` is configured (legacy
 * posted every new thread / reply to a hard-coded webhook). Mentions are
 * disabled so user content cannot ping @everyone. Fire-and-forget.
 */
export function relayToDiscord(content: string): void {
	const url = ENV.DISCORD_FORUM_WEBHOOK_URL;
	if (!url?.startsWith("https://")) {
		return;
	}
	postJsonWebhook(
		"forum.discord",
		url,
		{ allowed_mentions: { parse: [] }, content: content.slice(0, 1900) },
		{ timeoutMs: 5000 }
	);
}

export function publicUrl(path: string): string {
	return absoluteSiteUrl(path);
}

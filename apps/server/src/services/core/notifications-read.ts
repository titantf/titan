// Marking notifications read or unread: the website's inbox and the in-game
// one (#1933) share this, so both also clear what a browser still shows.
import { type mongoose, NotificationModel } from "@hype/db";

import { errorMessage } from "../../lib/errors";
import { logEvent } from "../../lib/request-log";
import { clearReadInBrowsers } from "../push/web-dispatch";

/** Who reads. `sessionId`: the browser it happens in (null: in the game). */
export interface NotificationReader {
	sessionId: string | null;
	userId: string;
}

/**
 * What the bell shows as one row however many players did it: "Ana and 23
 * others liked your post".
 */
const ONE_ROW_TYPES = [
	"forum.comment.like",
	"forum.reaction",
	"social.comment_like",
	"social.like",
	"social.reaction",
	"social.repost",
];

/** What of a payload says which post, thread or comment it is about. */
const ABOUT = ["commentId", "postId", "targetId", "threadId"] as const;

/**
 * These rows and the older unread ones that the bell folds into the same row
 * (#5822): it reads only the newest few, so it cannot name the rest.
 */
export async function withSameRow(
	userId: string,
	ids: readonly string[]
): Promise<string[]> {
	const given = await NotificationModel.find(
		{
			_id: { $in: [...ids] },
			recipientId: userId,
			type: { $in: ONE_ROW_TYPES },
		},
		{ createdAt: 1, payload: 1, type: 1 }
	)
		.sort({ createdAt: -1 })
		.lean<{ createdAt: Date; payload?: unknown; type: string }[]>();
	const rows = new Map<string, Record<string, unknown>>();
	for (const { createdAt, payload, type } of given) {
		const held = (payload ?? {}) as Record<string, unknown>;
		const about = ABOUT.map((name) => {
			const id = held[name];
			return [`payload.${name}`, typeof id === "string" ? id : null] as const;
		});
		const key = JSON.stringify([type, about]);
		// The newest one comes first: one that arrived after it stays unread.
		if (!rows.has(key) && about.some(([, id]) => id !== null)) {
			rows.set(key, {
				...Object.fromEntries(about),
				createdAt: { $lte: createdAt },
				type,
			});
		}
	}
	if (rows.size === 0) {
		return [...ids];
	}
	const same = await NotificationModel.find(
		{ $or: [...rows.values()], read: false, recipientId: userId },
		{ _id: 1 }
	).lean<{ _id: mongoose.Types.ObjectId }[]>();
	return [...new Set([...ids, ...same.map((row) => String(row._id))])];
}

/**
 * Marks the reader's own rows, returns how many changed. `read: false` marks
 * them unread again.
 */
export async function markNotifications(
	reader: NotificationReader,
	ids: readonly string[] | "all",
	read = true
): Promise<number> {
	const filter =
		ids === "all"
			? { read: false, recipientId: reader.userId }
			: { _id: { $in: [...ids] }, recipientId: reader.userId };
	const result = await NotificationModel.updateMany(filter, {
		$set: read ? { read: true, viewed: true } : { read: false },
	});
	if (read && result.modifiedCount > 0) {
		// Not awaited: the answer never waits for a push service.
		clearReadInBrowsers(reader, ids).catch((error: unknown) =>
			logEvent("warn", {
				action: "webpush.clear_failed",
				error: errorMessage(error),
			})
		);
	}
	return result.modifiedCount;
}

/**
 * Marks the unread rows of `recipientId` that match as read: what they tell
 * was seen elsewhere on the site, such as the chat of a message (#4369).
 */
export async function markSeenElsewhere(
	recipientId: mongoose.Types.ObjectId,
	filter: Record<string, unknown>
): Promise<void> {
	const rows = await NotificationModel.find(
		{ ...filter, read: false, recipientId },
		{ _id: 1 }
	).lean<{ _id: mongoose.Types.ObjectId }[]>();
	if (rows.length > 0) {
		await markNotifications(
			{ sessionId: null, userId: String(recipientId) },
			rows.map((row) => String(row._id))
		);
	}
}

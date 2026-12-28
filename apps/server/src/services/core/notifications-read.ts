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

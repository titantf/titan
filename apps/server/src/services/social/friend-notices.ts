// The two friend notifications (#149): a request came in, a request was
// accepted. How often a pair may cause one is decided by the callers.
import { type mongoose, NotificationModel, ProfileModel } from "@hype/db";

import { logEvent } from "../../lib/request-log";
import {
	markNotifications,
	markSeenElsewhere,
} from "../core/notifications-read";
import { notify } from "./notify";

type ObjectId = mongoose.Types.ObjectId;

export const FRIEND_REQUEST_NOTICE = "social.friend_request";
export const FRIEND_ACCEPT_NOTICE = "social.friend_accept";

/** One "accepted your request" per pair a day, as for "followed you". */
const ACCEPT_NOTICE_GAP_MS = 24 * 60 * 60 * 1000;

/** The change stands even when the bell could not be written. */
export async function quietly(notice: Promise<unknown>): Promise<void> {
	try {
		await notice;
	} catch (error) {
		logEvent("warn", { action: "social.friend.notice_failed" }, error);
	}
}

async function send(
	senderId: ObjectId,
	recipientId: ObjectId,
	notice: { text: (name: string) => string; title: string; type: string }
): Promise<void> {
	const sender = await ProfileModel.findOne(
		{ userId: senderId },
		{ name: 1, steamId: 1 }
	).lean<{ name?: string; steamId: string }>();
	if (!sender) {
		return;
	}
	await notify([
		{
			message: notice.text(sender.name || "A player"),
			payload: { href: `/u/${sender.steamId}`, steamId: sender.steamId },
			recipientId,
			senderId,
			title: notice.title,
			type: notice.type,
		},
	]);
}

/** Tells `recipientId` that `senderId` asks to be friends. */
export const noticeFriendRequest = (
	senderId: ObjectId,
	recipientId: ObjectId
): Promise<void> =>
	send(senderId, recipientId, {
		text: (name) =>
			`${name} sent you a friend request. Accept or decline it on their profile.`,
		title: "Friend Request",
		type: FRIEND_REQUEST_NOTICE,
	});

/**
 * The request of `senderId` is no longer open: `recipientId` answered it
 * (#4453), or it was taken back (#6664). Its notice is read.
 */
export const clearFriendRequestBell = (
	senderId: ObjectId,
	recipientId: ObjectId
): Promise<void> =>
	markSeenElsewhere(recipientId, { senderId, type: FRIEND_REQUEST_NOTICE });

/**
 * `senderId` asks again while `recipientId` may not get a second notice: the
 * one they have is unread again. No push and no email go out (#6664).
 */
export async function reopenFriendRequestBell(
	senderId: ObjectId,
	recipientId: ObjectId
): Promise<void> {
	const last = await NotificationModel.findOne(
		{ recipientId, senderId, type: FRIEND_REQUEST_NOTICE },
		{ _id: 1 }
	)
		.sort({ createdAt: -1 })
		.lean<{ _id: ObjectId }>();
	if (last) {
		await markNotifications(
			{ sessionId: null, userId: String(recipientId) },
			[String(last._id)],
			false
		);
	}
}

/** Tells `recipientId` that `senderId` accepted their request. */
export async function noticeFriendAccept(
	senderId: ObjectId,
	recipientId: ObjectId
): Promise<void> {
	await clearFriendRequestBell(recipientId, senderId);
	const recent = await NotificationModel.exists({
		createdAt: { $gt: new Date(Date.now() - ACCEPT_NOTICE_GAP_MS) },
		recipientId,
		senderId,
		type: FRIEND_ACCEPT_NOTICE,
	});
	if (recent) {
		return;
	}
	await send(senderId, recipientId, {
		text: (name) =>
			`${name} accepted your friend request. You are now friends.`,
		title: "Friend Request Accepted",
		type: FRIEND_ACCEPT_NOTICE,
	});
}

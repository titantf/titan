// The two friend notifications (#149): a request came in, a request was
// accepted. How often a pair may cause one is decided by the callers.
import { type mongoose, NotificationModel, ProfileModel } from "@hype/db";

import { markSeenElsewhere } from "../core/notifications-read";
import { notify } from "./notify";

type ObjectId = mongoose.Types.ObjectId;

export const FRIEND_REQUEST_NOTICE = "social.friend_request";
export const FRIEND_ACCEPT_NOTICE = "social.friend_accept";

/** One "accepted your request" per pair a day, as for "followed you". */
const ACCEPT_NOTICE_GAP_MS = 24 * 60 * 60 * 1000;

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

/** `recipientId` answered the request of `senderId`: its notice is read (#4453). */
export const clearFriendRequestBell = (
	senderId: ObjectId,
	recipientId: ObjectId
): Promise<void> =>
	markSeenElsewhere(recipientId, { senderId, type: FRIEND_REQUEST_NOTICE });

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

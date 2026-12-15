// The birthday notifications (category `items`, types BIRTHDAY_NOTICE_TYPES):
//   birthday.alert           "It's <name>'s birthday"            to each friend
//   birthday.gift_received   "You have a present from <name>"    to the receiver
//   birthday.gift_opened     "<name> opened your present"        to the sender
// The notification row itself is the live hint ("me" topic); the gift lists
// refresh through the `birthday-gifts` topic (../live/topic-routes.ts).
import {
	BIRTHDAY_SENT_PATH,
	type BirthdayNoticePayload,
	type BirthdayNoticeType,
	type BirthdayWrap,
	birthdayGiftPath,
	birthdayPresentPath,
} from "@hype/contracts/birthday-gifts";
import { NotificationModel } from "@hype/db";

import type { Id, Session } from "./common";

export interface BirthdayNotice {
	message: string;
	payload: BirthdayNoticePayload;
	recipientId: Id;
	senderId?: Id;
	title: string;
	type: BirthdayNoticeType;
}

/** Insert notices, inside the caller's transaction when `session` is given. */
export async function birthdayNotify(
	notices: readonly BirthdayNotice[],
	session?: Session | null
): Promise<void> {
	if (notices.length === 0) {
		return;
	}
	await NotificationModel.insertMany(
		notices.map((n) => ({
			category: "items" as const,
			message: n.message,
			payload: { ...n.payload },
			recipientId: n.recipientId,
			...(n.senderId ? { senderId: n.senderId } : {}),
			title: n.title,
			type: n.type,
		})),
		session ? { session } : {}
	);
}

/** "It's <name>'s birthday" for one friend. */
export const alertNotice = (
	friendId: Id,
	person: { name: string; steamId: string; userId: Id }
): BirthdayNotice => ({
	message: `Send ${person.name} a birthday gift from your inventory.`,
	payload: {
		href: birthdayGiftPath(person.steamId),
		steamId: person.steamId,
	},
	recipientId: friendId,
	senderId: person.userId,
	title: `It's ${person.name}'s birthday`,
	type: "birthday.alert",
});

/** "You have a present from <name>" for the receiver. */
export const receivedNotice = (gift: {
	giftId: Id;
	receiver: { steamId: string; userId: Id };
	sender: { name: string; steamId: string; userId: Id };
	wrap: BirthdayWrap;
}): BirthdayNotice => ({
	message: "Unwrap it on your profile whenever you like.",
	payload: {
		giftId: String(gift.giftId),
		href: birthdayPresentPath(gift.receiver.steamId, String(gift.giftId)),
		steamId: gift.sender.steamId,
		wrap: gift.wrap,
	},
	recipientId: gift.receiver.userId,
	senderId: gift.sender.userId,
	title: `You have a present from ${gift.sender.name}`,
	type: "birthday.gift_received",
});

/** "<name> opened your present" for the sender. */
export const openedNotice = (gift: {
	giftId: Id;
	receiver: { name: string; userId: Id };
	senderId: Id;
}): BirthdayNotice => ({
	message: "Your birthday gift was unwrapped.",
	payload: { giftId: String(gift.giftId), href: BIRTHDAY_SENT_PATH },
	recipientId: gift.senderId,
	senderId: gift.receiver.userId,
	title: `${gift.receiver.name} opened your present`,
	type: "birthday.gift_opened",
});

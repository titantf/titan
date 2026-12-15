// Who may send a birthday gift to whom. Every rule is checked on the server,
// on every send:
//   - the receiver exists, has an account and is not the sender;
//   - they are settled friends (mutual follows at least FRIEND_MIN_AGE_DAYS
//     old, @hype/contracts/friends: the farm's rule, so a fresh alt cannot
//     be used to move items);
//   - the receiver's profile is public (a private profile keeps its
//     birthday to itself, as on the home list) and has a birthday on file
//     whose gift window is open (./window.ts);
//   - the trade transfer check for both accounts runs next, in the same
//     transaction (./send.ts calls ./rules.ts `assertGiftTransfer`);
//   - the sender has not sent them a gift for this birthday yet (the unique
//     index on BirthdayGift is the last guard).
import { isSettledFriendship } from "@hype/contracts/friends";
import { BirthdayGiftModel, ProfileModel, UserModel } from "@hype/db";

import { friendsSince } from "../social/follows";
import {
	alreadySentError,
	giftError,
	type Id,
	type ObjectId,
	type Session,
	toObjectId,
} from "./common";
import { isPrivateHolder } from "./friends";
import { type BirthdayHolder, type GiftWindow, giftWindow } from "./window";

export interface GiftReceiver {
	avatar: string;
	name: string;
	steamId: string;
	userId: ObjectId;
}

interface ReceiverProfile extends BirthdayHolder {
	avatar?: string | null;
	name?: string | null;
	settings?: { privateProfile?: boolean | null; timezone?: string | null };
	steamId: string;
	userId?: ObjectId | null;
}

const RECEIVER_FIELDS = {
	avatar: 1,
	birthday: 1,
	name: 1,
	"settings.privateProfile": 1,
	"settings.timezone": 1,
	steamId: 1,
	userId: 1,
} as const;

const opts = (session?: Session | null) => (session ? { session } : {});

/**
 * Check every rule for `sender` giving to the player `toSteamId` at `now`.
 * Returns the receiver and the open gift window.
 */
export async function checkReceiver(
	sender: { steamId: string; userId: Id },
	toSteamId: string,
	now: Date,
	session?: Session | null
): Promise<{ receiver: GiftReceiver; window: GiftWindow }> {
	const profile = await ProfileModel.findOne(
		{ steamId: toSteamId },
		RECEIVER_FIELDS,
		opts(session)
	).lean<ReceiverProfile>();
	const userId = profile?.userId;
	const account = userId
		? await UserModel.exists({ _id: userId }).session(session ?? null)
		: null;
	if (!(profile && userId && account)) {
		throw giftError(404, "PLAYER_NOT_FOUND", "No player with that Steam ID.");
	}
	if (String(userId) === String(sender.userId)) {
		throw giftError(400, "SELF", "You cannot send a gift to yourself.");
	}
	const since = await friendsSince(
		userId,
		toObjectId(sender.userId),
		session ?? undefined
	);
	if (!since) {
		throw giftError(
			403,
			"NOT_FRIENDS",
			"Birthday gifts go to friends: you must follow each other."
		);
	}
	if (!isSettledFriendship(since, now)) {
		throw giftError(
			403,
			"FRIEND_TOO_NEW",
			"You became friends too recently to send gifts."
		);
	}
	if (isPrivateHolder(profile)) {
		throw giftError(
			403,
			"PRIVATE_PROFILE",
			"This player keeps their profile private, so their birthday is not shown."
		);
	}
	if (!(profile.birthday?.day && profile.birthday.month)) {
		throw giftError(409, "NO_BIRTHDAY", "This player has no birthday on file.");
	}
	const window = giftWindow(profile, now);
	if (!window) {
		throw giftError(
			409,
			"NOT_BIRTHDAY",
			"Gifts can be sent from the start of their birthday until a week after it."
		);
	}
	const sent = await BirthdayGiftModel.exists({
		birthdayYear: window.birthdayYear,
		receiverId: userId,
		senderId: sender.userId,
	}).session(session ?? null);
	if (sent) {
		throw alreadySentError();
	}
	return {
		receiver: {
			avatar: profile.avatar ?? "",
			name: profile.name || "A player",
			steamId: profile.steamId,
			userId,
		},
		window,
	};
}

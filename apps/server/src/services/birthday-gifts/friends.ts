// The viewer's friends whose birthday gift window is open (GET
// /api/birthday-gifts/friends): the data behind the birthday badge and the
// "Send a gift" button in the follows list, the home band and on profiles.
//
// Privacy: only settled friends (./eligibility.ts) are listed, only day and
// month of the birthday leave the server, and a player with a private
// profile is never listed (the same rule as the home "Birthdays today" list,
// ../core/birthday.ts `findBirthdaysToday`).
import type { BirthdayFriend } from "@hype/contracts/birthday-gifts";
import { isSettledFriendship } from "@hype/contracts/friends";
import { BirthdayGiftModel, ProfileModel } from "@hype/db";

import { mutualFriends } from "../social/follows";
import { type Id, type ObjectId, toObjectId } from "./common";
import { giftReceivers } from "./rules";
import { type BirthdayHolder, giftWindow } from "./window";

/** Friends read per request (the follows list shows no more). */
const FRIEND_SCAN = 500;

interface FriendProfile extends BirthdayHolder {
	avatar?: string | null;
	name?: string | null;
	nameColor?: string | null;
	settings?: { privateProfile?: boolean | null; timezone?: string | null };
	steamId: string;
	userId: ObjectId;
}

/** Whether a receiver keeps their birthday to themselves (private profile). */
export const isPrivateHolder = (profile: {
	settings?: { privateProfile?: boolean | null } | null;
}): boolean => profile.settings?.privateProfile === true;

/**
 * Settled friends of `viewerId` with a public birthday whose gift window is
 * open at `now`, birthdays today first, then by days left.
 */
export async function birthdayFriends(
	viewerId: Id,
	now: Date
): Promise<BirthdayFriend[]> {
	const friends = (
		await mutualFriends(toObjectId(viewerId), FRIEND_SCAN)
	).filter((f) => isSettledFriendship(f.since, now));
	if (friends.length === 0) {
		return [];
	}
	const profiles = await ProfileModel.find(
		{
			"birthday.day": { $gte: 1 },
			"settings.privateProfile": { $ne: true },
			userId: { $in: friends.map((f) => f.userId) },
		},
		{
			avatar: 1,
			"birthday.day": 1,
			"birthday.month": 1,
			name: 1,
			nameColor: 1,
			"settings.timezone": 1,
			steamId: 1,
			userId: 1,
		}
	).lean<FriendProfile[]>();
	const open = profiles.flatMap((profile) => {
		const window = giftWindow(profile, now);
		return window ? [{ profile, window }] : [];
	});
	if (open.length === 0) {
		return [];
	}
	const sent = await BirthdayGiftModel.find(
		{
			$or: open.map(({ profile, window }) => ({
				birthdayYear: window.birthdayYear,
				receiverId: profile.userId,
			})),
			senderId: toObjectId(viewerId),
		},
		{ receiverId: 1 }
	).lean<{ receiverId: ObjectId }[]>();
	const sentTo = new Set(sent.map((g) => String(g.receiverId)));
	// A friend the send would refuse (a ban) keeps the badge but cannot be
	// sent to: the same rules the send checks (./rules.ts).
	const receivable = await giftReceivers(
		open.map(({ profile }) => ({
			steamId: profile.steamId,
			userId: profile.userId,
		})),
		now
	);
	const banned = new Set(
		open.flatMap(({ profile }, i) =>
			receivable[i] ? [] : [String(profile.userId)]
		)
	);
	return open
		.map(({ profile, window }): BirthdayFriend => {
			const done = sentTo.has(String(profile.userId));
			return {
				avatar: profile.avatar ?? "",
				birthday: {
					day: profile.birthday?.day ?? 0,
					month: profile.birthday?.month ?? 0,
				},
				birthdayToday: window.today,
				canSend: !(done || banned.has(String(profile.userId))),
				daysLeft: window.daysLeft,
				name: profile.name || "A player",
				nameColor: profile.nameColor || null,
				sent: done,
				steamId: profile.steamId,
			};
		})
		.sort(
			(a, b) =>
				Number(b.birthdayToday) - Number(a.birthdayToday) ||
				b.daysLeft - a.daysLeft ||
				a.name.localeCompare(b.name)
		);
}

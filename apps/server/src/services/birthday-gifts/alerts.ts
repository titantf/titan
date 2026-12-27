// "It's <name>'s birthday" to each friend, once per birthday. Schedules run
// in UTC but a birthday starts at the player's own midnight
// (../core/birthday.ts), so the job runs every hour and tells the friends of
// every player whose birthday it is right now and who has not been
// announced to them for this birthday yet. BirthdayAlert rows are the dedupe
// key { birthdayUserId, birthdayYear, friendId }: a late, repeated or
// overlapping run tells nobody twice. A player with a private profile or no
// birthday on file is never announced. The year's birthday hat is not given
// here: the birthday email job gives it (../email/birthdays.ts).
import { isSettledFriendship } from "@hype/contracts/friends";
import { BirthdayAlertModel, ProfileModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";
import {
	BIRTHDAY_PROJECTION,
	birthdayCandidates,
	birthdayDaysFilter,
} from "../core/birthday";
import { mutualFriends } from "../social/follows";
import { shareBirthday } from "../social/moment-events-more";
import type { ObjectId } from "./common";
import { isPrivateHolder } from "./friends";
import { alertNotice, birthdayNotify } from "./notices";
import { giftReceivers } from "./rules";
import { type BirthdayHolder, giftWindow } from "./window";

/** Birthday profiles read per batch. */
const BATCH = 200;
/** Friends told per birthday (the follows list shows no more). */
const FRIEND_CAP = 500;

interface BirthdayProfile extends BirthdayHolder {
	_id: ObjectId;
	name?: string | null;
	settings?: { privateProfile?: boolean | null; timezone?: string | null };
	steamId: string;
	userId?: ObjectId | null;
}

export interface AlertRunResult {
	birthdays: number;
	failed: number;
	told: number;
}

/** Tell the settled friends of one player whose birthday it is. Returns how many. */
export async function alertFriendsOf(
	profile: BirthdayProfile,
	now: Date
): Promise<number> {
	const window = giftWindow(profile, now);
	const { userId } = profile;
	if (!(window?.today && userId)) {
		return 0;
	}
	const friends = (await mutualFriends(userId, FRIEND_CAP)).filter((f) =>
		isSettledFriendship(f.since, now)
	);
	if (friends.length === 0) {
		return 0;
	}
	const told = new Set(
		(
			await BirthdayAlertModel.find(
				{
					birthdayUserId: userId,
					birthdayYear: window.birthdayYear,
					friendId: { $in: friends.map((f) => f.userId) },
				},
				{ friendId: 1 }
			).lean<{ friendId: ObjectId }[]>()
		).map((a) => String(a.friendId))
	);
	const fresh = friends.filter((f) => !told.has(String(f.userId)));
	if (fresh.length === 0) {
		return 0;
	}
	const person = {
		name: profile.name || "A friend",
		steamId: profile.steamId,
		userId,
	};
	// One transaction: the dedupe rows and the notifications land together.
	// A run racing this one aborts on the unique index and tells nobody.
	await withTransaction(async (session) => {
		await BirthdayAlertModel.insertMany(
			fresh.map((f) => ({
				birthdayUserId: userId,
				birthdayYear: window.birthdayYear,
				friendId: f.userId,
				sentAt: now,
			})),
			{ session }
		);
		await birthdayNotify(
			fresh.map((f) => alertNotice(f.userId, person)),
			session
		);
	});
	return fresh.length;
}

/** One birthday that is today: tell the friends. */
async function celebrate(
	profile: BirthdayProfile,
	now: Date,
	result: AlertRunResult
): Promise<void> {
	// A player the send would refuse (a ban), or a profile with no account,
	// cannot receive a gift, so their friends are not told.
	const [receivable] = profile.userId
		? await giftReceivers(
				[{ steamId: profile.steamId, userId: profile.userId }],
				now
			)
		: [false];
	if (!receivable) {
		return;
	}
	result.birthdays += 1;
	if (isPrivateHolder(profile)) {
		return;
	}
	const window = giftWindow(profile, now);
	try {
		result.told += await alertFriendsOf(profile, now);
		// The feed post (#1739): once a birthday, like the friends' notice.
		if (profile.userId && window?.today) {
			await shareBirthday(
				profile.userId,
				{ steamId: profile.steamId, year: window.birthdayYear },
				{ now }
			);
		}
	} catch (error) {
		// Nothing of this birthday is lost: the next run tries again.
		result.failed += 1;
		logEvent(
			"warn",
			{ action: "birthday.alert_failed", userId: String(profile.userId) },
			error
		);
	}
}

/**
 * The run: every birthday that is today somewhere. Private profiles are
 * not announced to friends.
 */
export async function runBirthdayAlerts(
	now: Date,
	signal?: AbortSignal
): Promise<AlertRunResult> {
	const result: AlertRunResult = { birthdays: 0, failed: 0, told: 0 };
	let after: ObjectId | null = null;
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: batched sweep over today's birthdays
		const batch: BirthdayProfile[] = await ProfileModel.find(
			{
				...birthdayDaysFilter(birthdayCandidates(now)),
				...(after ? { _id: { $gt: after } } : {}),
			},
			{
				...BIRTHDAY_PROJECTION,
				name: 1,
				"settings.privateProfile": 1,
				steamId: 1,
				userId: 1,
			}
		)
			.sort({ _id: 1 })
			.limit(BATCH)
			.lean<BirthdayProfile[]>();
		if (batch.length === 0 || signal?.aborted) {
			break;
		}
		after = batch.at(-1)?._id ?? null;
		for (const profile of batch) {
			if (giftWindow(profile, now)?.today) {
				// biome-ignore lint/performance/noAwaitInLoops: one small transaction per birthday keeps the run safe to repeat
				await celebrate(profile, now, result);
			}
		}
	}
	return result;
}

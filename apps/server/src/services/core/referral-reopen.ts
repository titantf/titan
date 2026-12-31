// A referral whose inviter deletes their account before the reward (#5713): the
// new player did nothing wrong, so they are told and can name another player
// who invited them. Paying the new player alone would pay for accounts made
// only to be deleted. The 30 days still count from the first time they said it.
import { type mongoose, REFERRAL_REWARD_GEMS, ReferralModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { notify } from "./notifications";
import {
	REFERRAL_MIN_LEVEL,
	REFERRAL_MIN_PLAY_SECONDS,
	REFERRAL_QUALIFY_DAYS,
	referralDeadline,
} from "./referral-rules";

type ObjectId = mongoose.Types.ObjectId;

const DAY_MS = 86_400_000;

/** Rows whose 30 days are not over at `now`. */
const inTime = (now: Date) => ({
	createdAt: { $gt: new Date(now.getTime() - REFERRAL_QUALIFY_DAYS * DAY_MS) },
});

/** The reopened referral of a player, while they can still name somebody. */
export const openAgain = (referredSteamId: string, now: Date) => ({
	...inTime(now),
	referredSteamId,
	status: "reopened" as const,
});

const daysText = (ms: number) => {
	const days = Math.max(1, Math.ceil(ms / DAY_MS));
	return days === 1 ? "1 day" : `${days} days`;
};

/**
 * Take a player who deletes their account off the referrals that still wait,
 * and tell each new player. Safe to run again: a reopened row names nobody.
 */
export async function reopenReferralsOf(
	inviter: { steamId: string | null; userId: ObjectId },
	now: Date
): Promise<number> {
	const { steamId, userId } = inviter;
	const rows = await ReferralModel.find(
		{
			...inTime(now),
			$or: [
				{ referrerId: userId },
				...(steamId ? [{ referrerSteamId: steamId }] : []),
			],
			status: "waiting",
		},
		{ createdAt: 1, referredId: 1 }
	).lean<{ _id: ObjectId; createdAt: Date; referredId?: ObjectId | null }[]>();
	let reopened = 0;
	for (const { _id, createdAt, referredId } of rows) {
		if (!referredId) {
			continue;
		}
		const left = referralDeadline(createdAt).getTime() - now.getTime();
		// biome-ignore lint/performance/noAwaitInLoops: one small transaction per referral
		const done = await withTransaction(async (session) => {
			// A reward paid at the same moment wins: that row is no longer waiting.
			const { modifiedCount } = await ReferralModel.updateOne(
				{ _id, status: "waiting" },
				{
					$set: { referrerSteamId: "", status: "reopened" },
					$unset: { referrerId: "" },
				},
				{ session }
			);
			if (modifiedCount === 0) {
				return false;
			}
			await notify(
				{
					category: "support",
					href: "/referrals",
					message: `The player you said invited you deleted their account, so that referral cannot be paid. If another player invited you too, name them within ${daysText(left)}: you both still get ${REFERRAL_REWARD_GEMS.toLocaleString("en-US")} gems when you reach level ${REFERRAL_MIN_LEVEL} and ${REFERRAL_MIN_PLAY_SECONDS / 3600} hours of play.`,
					recipientId: referredId,
					title: "Who else invited you?",
					type: "referral.reopened",
				},
				session
			);
			return true;
		});
		reopened += done ? 1 : 0;
	}
	return reopened;
}

// Unfollows (#924). An unfollow deletes its row, so it is counted the moment
// it happens: once on the day itself, and once on the day the follow was
// made, so that day's new follows stay right.
import { type mongoose, ProfileInsightDayModel } from "@hype/db";

import { logEvent } from "../../../lib/request-log";
import { utcDay } from "../reader";

type ObjectId = mongoose.Types.ObjectId;

/** A follow that was just removed. */
export interface RemovedFollow {
	createdAt?: Date | null;
	followeeId: ObjectId;
}

const add = (
	userId: ObjectId,
	day: string,
	count: { lostFollows: 1 } | { unfollows: 1 }
) => ({
	updateOne: {
		filter: { day, userId },
		update: { $inc: count },
		upsert: true,
	},
});

/** Best effort: the unfollow itself never fails on the count. */
export async function countUnfollows(
	removed: readonly RemovedFollow[],
	now = new Date()
): Promise<void> {
	if (removed.length === 0) {
		return;
	}
	try {
		await ProfileInsightDayModel.bulkWrite(
			removed.flatMap((follow) => [
				add(follow.followeeId, utcDay(now), { unfollows: 1 }),
				...(follow.createdAt
					? [
							add(follow.followeeId, utcDay(follow.createdAt), {
								lostFollows: 1,
							}),
						]
					: []),
			])
		);
	} catch (error) {
		logEvent("warn", { action: "social.insights.unfollow_failed" }, error);
	}
}

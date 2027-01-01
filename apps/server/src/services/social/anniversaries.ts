// "Ana and Bo have been married for 3 years" (#1739): one post per couple on
// the day they married, every year. A job looks once a day (UTC), and a second
// run of the same day posts nothing new. Both partners decide: one private
// profile or one switch off, and there is no post.
import { MarriageModel, type mongoose, PostModel } from "@hype/db";

import { Failures } from "../../lib/failures";
import { loadProfileCards } from "../core/user-cards";
import { feedPlayer, shareMoment, sharesMoment } from "./moment-posts";

type ObjectId = mongoose.Types.ObjectId;

interface Couple {
	_id: ObjectId;
	since: Date;
	sourceUserId?: ObjectId | null;
	targetUserId?: ObjectId | null;
}

const LEAP_DAY = 229;

/** The days, as month and day in one number, that are celebrated on `now`. */
function daysOf(now: Date): number[] {
	const today = (now.getUTCMonth() + 1) * 100 + now.getUTCDate();
	const leapYear =
		new Date(Date.UTC(now.getUTCFullYear(), 1, 29)).getUTCDate() === 29;
	return today === LEAP_DAY - 1 && !leapYear ? [today, LEAP_DAY] : [today];
}

const yearsSince = (since: Date, now: Date) =>
	now.getUTCFullYear() - since.getUTCFullYear();

/** The couples that married on this day of an earlier year. */
const couplesOf = (now: Date) =>
	MarriageModel.find({
		$expr: {
			$in: [
				{
					$add: [
						{ $multiply: [{ $month: "$since" }, 100] },
						{ $dayOfMonth: "$since" },
					],
				},
				daysOf(now),
			],
		},
		since: { $lt: new Date(Date.UTC(now.getUTCFullYear(), 0, 1)) },
		sourceUserId: { $ne: null },
		targetUserId: { $ne: null },
	})
		.select("since sourceUserId targetUserId")
		.lean<Couple[]>();

async function shareAnniversary(couple: Couple, now: Date): Promise<boolean> {
	const { sourceUserId, targetUserId } = couple;
	if (!(sourceUserId && targetUserId)) {
		return false;
	}
	const [source, target, cards] = await Promise.all([
		feedPlayer(sourceUserId),
		feedPlayer(targetUserId),
		loadProfileCards([targetUserId]),
	]);
	const partnerName = cards.get(String(targetUserId))?.name;
	if (
		!(
			source &&
			target &&
			partnerName &&
			sharesMoment(source, "anniversary") &&
			sharesMoment(target, "anniversary")
		)
	) {
		return false;
	}
	const payload = {
		partnerName,
		partnerSteamId: target.steamId,
		years: yearsSince(couple.since, now),
	};
	// Removed posts count too: a player who took it down gets no second one.
	const told = await PostModel.exists({
		authorId: sourceUserId,
		kind: "anniversary",
		"payload.partnerSteamId": payload.partnerSteamId,
		"payload.years": payload.years,
	});
	if (told) {
		return false;
	}
	await shareMoment("anniversary", sourceUserId, payload, () => payload, {
		now,
	});
	return true;
}

/**
 * Post today's wedding anniversaries. The next run is for another day, so a
 * post that fails does not hold up the couples after it.
 */
export async function shareAnniversaries(
	now: Date
): Promise<{ couples: number; posted: number }> {
	const couples = await couplesOf(now);
	const failures = new Failures();
	let posted = 0;
	for (const couple of couples) {
		// biome-ignore lint/performance/noAwaitInLoops: a handful a day, one after the other
		const shared = await failures.run(
			{ action: "social.anniversary_failed", marriageId: String(couple._id) },
			() => shareAnniversary(couple, now)
		);
		if (shared) {
			posted += 1;
		}
	}
	failures.throwIfAny("wedding anniversaries could not be posted");
	return { couples: couples.length, posted };
}

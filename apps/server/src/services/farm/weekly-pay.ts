// The weekly credit cap the arcade games share: one FarmWeek row per user and
// UTC week counts every credit Titan Farm and Fort Fortune pay out. Both games
// claim through `claimWeeklyCredits`, so there is one cap and never a second.
import { farmWeek, farmWeeklyPay } from "@hype/contracts/farm-catalog";
import { FarmWeekModel } from "@hype/db";

import type { ObjectId, Session } from "./plot";

/** Arcade credits paid to a user this UTC week. */
export async function paidThisWeek(
	userId: ObjectId,
	now: Date,
	session?: Session
): Promise<number> {
	const row = await FarmWeekModel.findOne(
		{ userId, week: farmWeek(now) },
		{ paidCents: 1 },
		session ? { session } : {}
	).lean<{ paidCents?: number }>();
	return row?.paidCents ?? 0;
}

/**
 * Raise this week's paid credits by up to `cents`, in the caller's
 * transaction. Returns what may be paid (0 once the cap is reached), or null
 * when another payout moved the counter between the read and the raise: the
 * caller then throws its busy error, so its transaction rolls back whole.
 */
export async function claimWeeklyCredits(
	userId: ObjectId,
	cents: number,
	now: Date,
	session: Session
): Promise<number | null> {
	const week = farmWeek(now);
	const row = await FarmWeekModel.findOneAndUpdate(
		{ userId, week },
		{ $setOnInsert: { paidCents: 0 } },
		{ returnDocument: "after", session, upsert: true }
	).lean<{ _id: ObjectId; paidCents: number }>();
	const paid = row?.paidCents ?? 0;
	const pay = farmWeeklyPay(paid, cents);
	if (pay === 0) {
		return 0;
	}
	const raised = await FarmWeekModel.updateOne(
		{ _id: row?._id, paidCents: paid },
		{ $inc: { paidCents: pay } },
		{ session }
	);
	return raised.modifiedCount === 1 ? pay : null;
}

// What happens to the pet stadiums by itself (#3613): the hours are counted,
// hungry pets go home, and a day that is over is paid, once.

import type { mongoose } from "@hype/db";
import { PetStadiumDayModel, PetStadiumModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { credit } from "@hype/db/lib/wallet";

import { logEvent } from "../../../lib/request-log";
import { tellPaid } from "./stadium-notices";
import {
	payDay,
	saveStadium,
	settleStadium,
	takeStadium,
} from "./stadium-state";

type ObjectId = mongoose.Types.ObjectId;

const BATCH = 500;
/** A day is paid this long after it ended, when its last hours are counted. */
const PAY_WAIT_MS = 10 * 60_000;

/** Bring every stadium up to date that has something due. */
export async function settleDueStadiums(
	signal: AbortSignal,
	now = new Date()
): Promise<number> {
	const due = await PetStadiumModel.find(
		{ dueAt: { $lte: now, $type: "date" } },
		{ map: 1 }
	)
		.sort({ dueAt: 1 })
		.limit(BATCH)
		.lean<{ map: string }[]>();
	let done = 0;
	for (const { map } of due) {
		if (signal.aborted) {
			break;
		}
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one stadium at a time
			await withTransaction(async (session) => {
				const stadium = await takeStadium(map, session);
				if (stadium) {
					await settleStadium(stadium, now, session);
					await saveStadium(stadium, session);
				}
			});
			done += 1;
		} catch (error) {
			// One that fails must not hold up the others; the next run tries again.
			logEvent("error", { action: "pets.stadium_settle_failed", map }, error);
		}
	}
	return done;
}

export interface StadiumPayResult {
	/** Days that could not be paid; the next run tries them again. */
	failed: number;
	paid: number;
}

/** Pay one player's day. The change of `open` pays it once. */
const payOne = (_id: ObjectId): Promise<boolean> =>
	withTransaction(async (session) => {
		const row = await PetStadiumDayModel.findOneAndUpdate(
			{ _id, open: true },
			{ $set: { open: false } },
			{ session }
		).lean<{
			_id: ObjectId;
			cents: number;
			day: string;
			userId: ObjectId;
		}>();
		if (!row) {
			return false;
		}
		if (row.cents > 0) {
			await credit(row.userId, "credits", row.cents, {
				meta: { day: row.day },
				reason: "inventory.pet-stadium",
				ref: { id: row._id, type: "PetStadiumDay" },
				session,
			});
			await tellPaid(row.userId, row.cents, session);
		}
		return true;
	});

/** Pay every day that is over. One that fails does not hold up the others. */
export async function payStadiumDays(
	signal: AbortSignal,
	now = new Date()
): Promise<StadiumPayResult> {
	const today = payDay(new Date(now.getTime() - PAY_WAIT_MS));
	const result: StadiumPayResult = { failed: 0, paid: 0 };
	let after: ObjectId | null = null;
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: one batch at a time
		const due: { _id: ObjectId }[] = await PetStadiumDayModel.find(
			{
				day: { $lt: today },
				open: true,
				...(after ? { _id: { $gt: after } } : {}),
			},
			{ _id: 1 }
		)
			.sort({ _id: 1 })
			.limit(BATCH)
			.lean<{ _id: ObjectId }[]>();
		for (const { _id } of due) {
			if (signal.aborted) {
				return result;
			}
			try {
				// biome-ignore lint/performance/noAwaitInLoops: one player's day at a time
				if (await payOne(_id)) {
					result.paid += 1;
				}
			} catch (error) {
				result.failed += 1;
				logEvent(
					"error",
					{ action: "pets.stadium_pay_failed", dayId: String(_id) },
					error
				);
			}
		}
		if (due.length < BATCH) {
			return result;
		}
		after = due.at(-1)?._id ?? null;
	}
}

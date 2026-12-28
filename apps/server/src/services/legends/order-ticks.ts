// Folds what players did for a legend's orders (`LegendOrderTick`, inserted by
// game events) into the orders (#775, ./fight.ts). A legend's orders are made
// at its turn as the community target, but an MvM wave brings any awake one:
// a tick with no order yet waits for it, a day at most, and then counts (#4091).
import { LegendOrderModel, LegendOrderTickModel, mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

type Id = mongoose.Types.ObjectId;

const DAY_MS = 86_400_000;
/** Ticks folded per run (a backlog drains over several runs). */
export const LEGEND_TICK_BATCH = 20_000;

/** Ticks whose order exists, and those that waited a day for one. */
async function readyTicks(now: Date) {
	const dayAgo = new Date(now.getTime() - DAY_MS);
	const orders = await LegendOrderModel.find(
		{ endsAt: { $gt: dayAgo } },
		{ _id: 0, bossId: 1, code: 1, day: 1 }
	).lean<{ bossId: Id; code: string; day: number }[]>();
	const waited = mongoose.Types.ObjectId.createFromTime(
		Math.floor(dayAgo.getTime() / 1000)
	);
	return await LegendOrderTickModel.find(
		{
			$or: [
				{ _id: { $lt: waited } },
				...orders.map(({ bossId, code, day }) => ({ bossId, code, day })),
			],
		},
		{ amount: 1, bossId: 1, code: 1, day: 1 }
	)
		.sort({ _id: 1 })
		.limit(LEGEND_TICK_BATCH)
		.lean<
			{ _id: Id; amount: number; bossId: Id; code: string; day: number }[]
		>();
}

/**
 * Fold pending ticks into their orders. A tick whose order did not come
 * within a day is dropped.
 */
export async function foldLegendOrderTicks(
	now: Date = new Date()
): Promise<number> {
	const ticks = await readyTicks(now);
	if (ticks.length === 0) {
		return 0;
	}
	const sums = new Map<
		string,
		{ amount: number; bossId: Id; code: string; day: number }
	>();
	for (const t of ticks) {
		const key = `${String(t.bossId)}:${t.day}:${t.code}`;
		const sum = sums.get(key) ?? { ...t, amount: 0 };
		sum.amount += t.amount;
		sums.set(key, sum);
	}
	await withTransaction(async (session) => {
		await LegendOrderModel.bulkWrite(
			[...sums.values()].map((s) => ({
				updateOne: {
					filter: { bossId: s.bossId, code: s.code, day: s.day },
					update: { $inc: { progress: s.amount } },
				},
			})),
			{ ordered: false, session }
		);
		await LegendOrderTickModel.deleteMany(
			{ _id: { $in: ticks.map((t) => t._id) } },
			{ session }
		);
	});
	return ticks.length;
}

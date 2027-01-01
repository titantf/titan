// The seconds a player played today and in the six days before, from their
// `GamePlaytimeDay` buckets: for the limit of a day and the weekly rewards.
import { GamePlaytimeDayModel } from "@hype/db";

import { type EarlyRead, earlyAnswer } from "../core/early-reads";
import type { EventCtx } from "../core/registry";
import { daysBefore, utcDay } from "./util";

interface WeekPlay {
	/** Seconds of the six days before today. */
	earlier: number;
	today: number;
}

async function readWeek(
	steamId: string,
	at: Date,
	session?: EventCtx["session"]
): Promise<WeekPlay> {
	const today = utcDay(at);
	const rows = await GamePlaytimeDayModel.find(
		{ day: { $gte: daysBefore(at, 6) }, steamId },
		{ day: 1, total: 1 },
		{ session }
	).lean<{ day: string; total?: number }[]>();
	const week = { earlier: 0, today: 0 };
	for (const { day, total = 0 } of rows) {
		week[day === today ? "today" : "earlier"] += total;
	}
	return week;
}

/** Read before the transaction of the report (#1459). */
export const earlyWeek: EarlyRead<WeekPlay> = {
	load: ({ receivedAt, steamId }) => readWeek(steamId, receivedAt),
};

/**
 * The week before this event adds its own seconds. What was read early may miss
 * a report saved in the same moment: that only matters close to the limit of a
 * day, so from `exactFrom` seconds today on it is read in the transaction.
 */
export async function weekBefore(
	ctx: EventCtx,
	steamId: string,
	exactFrom: number
): Promise<WeekPlay> {
	const early = earlyAnswer(ctx, earlyWeek);
	return early && early.today < exactFrom
		? early
		: await readWeek(steamId, ctx.receivedAt, ctx.session);
}

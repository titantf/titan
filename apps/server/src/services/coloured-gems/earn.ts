// Coloured gems earned by playing (#184). Paid in the transaction of the
// reward they come with, so a retry of that reward pays nothing more. What
// pays and how much, and the daily limit, are in
// @hype/contracts/coloured-gem-rules.
import {
	COLOURED_GEM_SOURCES,
	COLOURED_GEMS,
	type ColouredGemSource,
	colouredGemDay,
	colouredGemReason,
	colouredGemSourceOf,
} from "@hype/contracts/coloured-gem-rules";
import { ColouredGemDayModel, type mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { applyColouredGems } from "@hype/db/lib/wallet";

import type { EventCtx } from "../game/core/registry";

export interface ColouredGemEarning {
	now: Date;
	/** What was done. One thing pays a source once. */
	ref: { id: mongoose.Types.ObjectId | string; type: string };
	session?: mongoose.ClientSession;
	source: ColouredGemSource;
	/** How often it was done, for a report that counts (rounds won). */
	times?: number;
	userId: mongoose.Types.ObjectId;
}

/**
 * Pay the coloured gems of one thing done, up to the daily limit of its
 * colour (UTC day of `now`, the server's clock). Returns what was paid: 0 at
 * the limit, and 0 for a thing that was paid already.
 */
export const earnColouredGems = ({
	now,
	ref,
	session: outer,
	source,
	times = 1,
	userId,
}: ColouredGemEarning): Promise<number> =>
	withTransaction(
		async (session) => {
			const { amount, colour } = COLOURED_GEM_SOURCES[source];
			const { currency, dailyLimit } = COLOURED_GEMS[colour];
			const paidFor = `${source}:${String(ref.id)}`;
			// One row per player, colour and day: two payments at once conflict
			// here, so together they never pass the limit.
			const row = await ColouredGemDayModel.findOneAndUpdate(
				{ colour, day: colouredGemDay(now), userId },
				{ $setOnInsert: { earned: 0, paidFor: [] } },
				{ returnDocument: "after", session, upsert: true }
			).lean();
			if (!row || row.paidFor.includes(paidFor)) {
				return 0;
			}
			const paid = Math.min(amount * times, dailyLimit - row.earned);
			if (paid <= 0) {
				return 0;
			}
			await ColouredGemDayModel.updateOne(
				{ _id: row._id },
				{ $inc: { earned: paid }, $push: { paidFor } },
				{ session }
			);
			const reason = colouredGemReason(source);
			await applyColouredGems(
				userId,
				{ [currency]: paid },
				{ reason, ref, session }
			);
			return paid;
		},
		{ session: outer }
	);

/** Pay `source` for a game event. Only our own servers and the site pay. */
export async function earnFromEvent(
	ctx: EventCtx,
	userId: mongoose.Types.ObjectId,
	source: ColouredGemSource,
	{ ref, times }: Partial<Pick<ColouredGemEarning, "ref" | "times">> = {}
): Promise<void> {
	if (ctx.server.trust !== "official") {
		return;
	}
	await earnColouredGems({
		now: ctx.receivedAt,
		ref: ref ??
			ctx.ledgerRef ?? { id: String(ctx.gameEventId), type: "GameEvent" },
		session: ctx.session,
		source,
		times,
		userId,
	});
}

/** The coloured gems that come with a grant of the reward kernel, if any. */
export async function payColouredGems(
	ctx: EventCtx,
	userId: mongoose.Types.ObjectId,
	{ reason, ref }: { reason: string; ref?: ColouredGemEarning["ref"] }
): Promise<void> {
	const source = colouredGemSourceOf(reason);
	if (source) {
		await earnFromEvent(ctx, userId, source, { ref });
	}
}

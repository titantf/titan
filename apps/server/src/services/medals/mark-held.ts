// The one-time "New" marking of #226: medals and board titles (titles of the
// day, region owners) that players got before new items were marked. Nobody was
// told they had them. Runs once, from scripts/backfill-medal-items.ts: the
// `data_migrations` marker is written in the same transaction, so a second
// run can never bring back a mark its owner has cleared.
import { mongoose, StoreItemModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { markCopiesNew, unmarkedCopies } from "../inventory/new-copies";
import { BOARD_TITLE_KEYS } from "../titles/board-items";
import { hasMarker } from "../titles/title-markers";

/** `data_migrations` marker of the marking. */
export const MARK_HELD_ID = "medals-titles-marked-new";

/**
 * New items have been marked as they arrive since that morning (5bb50dcb, the
 * first marked copy is from 09:28 UTC). A later copy without the mark was
 * looked at by its owner, so only older copies are marked here.
 */
export const NEW_MARKS_SINCE = new Date("2026-12-22T09:00:00.000Z");

export interface MarkHeldResult {
	/** The marking ran before: nothing was changed. */
	already: boolean;
	medals: number;
	/** Players with at least one of those copies. */
	players: number;
	titles: number;
}

const NOTHING: MarkHeldResult = {
	already: true,
	medals: 0,
	players: 0,
	titles: 0,
};

/** Mark them; without `write` only count what would be marked. */
export async function markHeldCopiesNew({
	write,
}: {
	write: boolean;
}): Promise<MarkHeldResult> {
	if (await hasMarker(MARK_HELD_ID)) {
		return NOTHING;
	}
	const [medalItems, titleItems] = (await Promise.all([
		StoreItemModel.distinct("_id", { medalKey: { $type: "string" } }),
		StoreItemModel.distinct("_id", {
			titleKey: { $in: [...BOARD_TITLE_KEYS] },
		}),
	])) as [mongoose.Types.ObjectId[], mongoose.Types.ObjectId[]];
	if (!write) {
		const [medals, titles] = await Promise.all([
			unmarkedCopies(medalItems, NEW_MARKS_SINCE),
			unmarkedCopies(titleItems, NEW_MARKS_SINCE),
		]);
		return {
			already: false,
			medals: medals.length,
			players: new Set([...medals, ...titles].map((c) => String(c.userId)))
				.size,
			titles: titles.length,
		};
	}
	try {
		return await withTransaction(async (session) => {
			const medals = await unmarkedCopies(medalItems, NEW_MARKS_SINCE, session);
			const titles = await unmarkedCopies(titleItems, NEW_MARKS_SINCE, session);
			const copies = [...medals, ...titles];
			const changed = await markCopiesNew(
				copies.map((c) => c._id),
				session
			);
			// Insert, not upsert: a second run at the same time fails here and
			// its marks roll back.
			await mongoose.connection
				.collection<{ _id: string; at: Date; changed: number }>(
					"data_migrations"
				)
				.insertOne({ _id: MARK_HELD_ID, at: new Date(), changed }, { session });
			return {
				already: false,
				medals: medals.length,
				players: new Set(copies.map((c) => String(c.userId))).size,
				titles: titles.length,
			};
		});
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			return NOTHING;
		}
		throw error;
	}
}

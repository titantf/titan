// How many cards of each trading card series a player has, for their card
// collector level (./player-levels.ts). The same counts as the card page
// (../inventory/card-list.ts), which reads every series on its own with
// everything it shows of a card: here two small reads for all series (#4616).
import { InventoryItemModel, type mongoose, StoreItemModel } from "@hype/db";

import { CARD_SERIES, inLegacySet } from "../inventory/catalog";
import { ownedCounts } from "../inventory/owned-counts";
import { NOT_WRAPPED } from "../inventory/wrapped";

type Id = mongoose.Types.ObjectId;

/** The player's different cards and all cards of each series, in its order. */
export async function cardSeriesCounts(
	userId: Id
): Promise<{ owned: number; total: number }[]> {
	const cards = await StoreItemModel.find(
		{
			$or: CARD_SERIES.flatMap(({ set }) =>
				(set.ranges ?? []).map(([lo, hi]) => ({
					legacyId: { $gte: lo, $lte: hi },
				}))
			),
		},
		{ legacyId: 1 }
	).lean<{ _id: Id; legacyId?: number | null }[]>();
	const counts = await ownedCounts(
		InventoryItemModel,
		userId,
		cards.map((card) => card._id),
		// A wrapped card stays a surprise, as on the card page (#2425).
		NOT_WRAPPED
	);
	return CARD_SERIES.map(({ set }) => {
		const series = cards.filter((card) =>
			inLegacySet(card.legacyId, { ranges: set.ranges })
		);
		return {
			owned: series.filter((card) => counts.has(String(card._id))).length,
			total: series.length,
		};
	});
}

// The trading card page: each series with its cards and the player's copies.
import { InventoryItemModel, type mongoose, StoreItemModel } from "@hype/db";
import { cardBases, cardDesigner, fullCardImage } from "./card-bases";
import { CARD_SERIES, type StoreItemLike, toItemDefView } from "./catalog";
import { ownedCounts } from "./queries";
import { NOT_WRAPPED } from "./wrapped";

type Id = string | mongoose.Types.ObjectId;

/** load_trading_cards.php */
export function listCardSeries(userId: Id) {
	return Promise.all(
		CARD_SERIES.map(async (series) => {
			const ranges = series.set.ranges ?? [];
			const cards = await StoreItemModel.find({
				$or: ranges.map(([lo, hi]) => ({ legacyId: { $gte: lo, $lte: hi } })),
			})
				.sort({ legacyId: 1 })
				.lean();
			const counts = await ownedCounts(
				InventoryItemModel,
				userId,
				cards.map((c) => c._id),
				// Crafting leaves a present alone, and it stays a surprise (#2425).
				NOT_WRAPPED
			);
			const bases = await cardBases(cards);
			const views = cards.map((card) => {
				const view = toItemDefView(card as StoreItemLike);
				return {
					...view,
					base: bases.get(card.legacyId ?? 0) ?? null,
					count: counts.get(view.itemId) ?? 0,
					designer: cardDesigner(card.legacyId),
					fullImage: fullCardImage(view.image),
				};
			});
			const owned = views.filter((v) => v.count > 0).length;
			return {
				cards: views,
				craftable: views.length > 0 && owned === views.length,
				id: series.id,
				owned,
				title: series.title,
				total: views.length,
			};
		})
	);
}

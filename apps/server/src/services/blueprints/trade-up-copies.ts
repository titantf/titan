// The copies a player can trade up (#342), each with what it counts for. A copy
// with paint, a name, a kill count or an effect, or a Shiny one, is not one of them.
// Equipped, favourite and traded ones are, with that reason, as in
// ./inventory.ts. The copy of a look worn on the website is left out (#6703): it
// comes off on the page where the player put it on, not here.
import type { OwnedItem } from "@hype/contracts/blueprints";
import { TRADE_UP_STEPS } from "@hype/contracts/item-upgrades";
import type { MarketPrice } from "@hype/contracts/trade-posts";
import { InventoryItemModel, type mongoose } from "@hype/db";

import { tradedCopies } from "../inventory/auto-slot-rules";
import { type CatalogItem, storeCatalog } from "../inventory/catalog-cache";
import type { Id } from "../inventory/items";
import {
	copyBasis,
	isUpgradeable,
	PLAIN_COPY,
} from "../inventory/upgrade-rules";
import { wornLookCopies } from "../inventory/worn-looks";
import { wornCopyIds } from "../inventory/worn-now";
import { marketPrices } from "../market/item-prices";
import type { CraftCopy } from "./inventory";
import { craftItemDef } from "./item-def";

/** The newest copies of each rarity the page gets: a trade-up takes ten. */
const SHOWN_PER_RARITY = 300;

/** A copy for a trade-up, and what the shop's buy-back counts for it. */
export interface TradeUpCopy extends CraftCopy {
	basis: number;
}

interface Row {
	_id: mongoose.Types.ObjectId;
	favourite?: boolean | null;
	heldUntil?: Date | null;
	itemId: mongoose.Types.ObjectId;
	noResale?: boolean | null;
	paidPrice?: number | null;
}

type Prices = Map<string, MarketPrice>;

/** Market prices of the picked copies' items, read before a craft starts. */
export async function pricesOfCopies(
	userId: Id,
	ids: readonly string[]
): Promise<Prices> {
	const rows = await InventoryItemModel.find(
		{ _id: { $in: ids }, userId },
		{ itemId: 1 }
	).lean();
	return marketPrices(rows.map(({ itemId }) => itemId));
}

function readRows(
	userId: Id,
	defs: readonly CatalogItem[],
	limit: number,
	{
		ids,
		session,
	}: { ids?: readonly string[]; session?: mongoose.ClientSession }
): Promise<Row[]> {
	return InventoryItemModel.find(
		{
			itemId: { $in: defs.map(({ id }) => id) },
			userId,
			...PLAIN_COPY,
			...(ids ? { _id: { $in: ids } } : {}),
		} as Record<string, unknown>,
		{ favourite: 1, heldUntil: 1, itemId: 1, noResale: 1, paidPrice: 1 }
	)
		.sort({ _id: -1 })
		.limit(limit)
		.session(session ?? null)
		.lean<Row[]>();
}

/**
 * The copies that fit a trade-up: the newest of each rarity for the page, or
 * the picked ones (`ids`) inside a craft, with the prices read before it.
 */
export async function tradeUpCopies(
	userId: Id,
	picked?: {
		ids: readonly string[];
		prices: Prices;
		session: mongoose.ClientSession;
	}
): Promise<TradeUpCopy[]> {
	const catalog = await storeCatalog();
	const defs = [...catalog.values()].filter(isUpgradeable);
	const ofRarity = (quality: string) =>
		defs.filter((def) => def.quality === quality);
	const rows = picked
		? await readRows(userId, defs, picked.ids.length, picked)
		: (
				await Promise.all(
					TRADE_UP_STEPS.map(({ from }) =>
						readRows(userId, ofRarity(from), SHOWN_PER_RARITY, {})
					)
				)
			).flat();
	if (rows.length === 0) {
		return [];
	}
	const itemIds = rows.map(({ itemId }) => itemId);
	const session = picked?.session ?? null;
	const worn = await wornCopyIds(userId, itemIds, session);
	const looks = await wornLookCopies(userId, itemIds, picked?.session);
	const traded = await tradedCopies(userId, session);
	const prices = picked?.prices ?? (await marketPrices(itemIds));
	return rows.flatMap((row) => {
		const def = catalog.get(String(row.itemId));
		const id = String(row._id);
		if (!def || looks.has(id)) {
			return [];
		}
		const basis = copyBasis(def, row.paidPrice);
		const item: OwnedItem = {
			...craftItemDef(def),
			acquiredAt: row._id.getTimestamp().toISOString(),
			equipped: worn.has(id),
			favourite: Boolean(row.favourite),
			id,
			inTrade: traded.has(id),
			listed: false,
			tradable: true,
			uncraftable: false,
			// Cheap ones from the Marketplace never count for their shop price.
			worth: Math.min(
				basis,
				prices.get(def.id)?.cents ?? Number.POSITIVE_INFINITY
			),
		};
		return [{ basis, heldUntil: row.heldUntil, item, noResale: row.noResale }];
	});
}

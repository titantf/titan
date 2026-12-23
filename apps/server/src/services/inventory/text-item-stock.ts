// The shop stock of the text item categories (#932): Join, Join Team and Leave
// Messages, Death Cards, Spectator and Dead Tags, Hud Titles, Prefix Dividers
// and Chat Bubbles. The texts are in text-item-stock-rows.ts, the Chat Bubbles
// are the priced starters of chat-bubbles.ts. The ensure job writes them to
// the catalog; existing rows (and staff edits) stay as they are.
import { TITLE_ITEM_IMAGE } from "@hype/contracts/player-titles";
import { StoreItemModel } from "@hype/db";

import { invalidateStoreCatalog } from "./catalog-cache";
import { STARTER_BUBBLES, starterItemFields } from "./chat-bubbles";
import { type CatalogItemDef, ensureReleasedItems } from "./released-items";
import { type StockQuality, TEXT_ITEM_STOCK } from "./text-item-stock-rows";

/** Legacy ids 4700 on, 16 per category, clear of the Gravestone Messages (4600-4699). */
export const STOCK_FIRST_ID = 4700;
export const STOCK_ROWS_MAX = 16;
/** The Chat Bubbles, in STARTER_BUBBLES order. */
export const BUBBLE_FIRST_ID = 4900;

/** Integer cents by quality, as the Gravestone Messages. */
const PRICE: Record<StockQuality, number> = {
	Common: 2999,
	Epic: 14_999,
	Legendary: 49_999,
	Rare: 9999,
	Uncommon: 4999,
};

export const TEXT_STOCK_ITEMS: readonly CatalogItemDef[] =
	TEXT_ITEM_STOCK.flatMap(({ rows, type, use }, category) =>
		rows.map(
			([quality, name, colour, text], row): CatalogItemDef => ({
				description: `${use.replace("{text}", () => text)} Equip it in your loadout's ${type} slot.`,
				function: `${colour}|${text}`,
				image: TITLE_ITEM_IMAGE,
				legacyId: STOCK_FIRST_ID + category * STOCK_ROWS_MAX + row,
				name: `${type}: ${name}`,
				price: PRICE[quality],
				quality,
				type,
			})
		)
	);

/** The text a Spectator Tag was listed with, before chat showed *SPEC* (#1535). */
export const oldSpectatorTagText = (text: string): string =>
	`Shows "${text}" in front of your name in chat while you spectate. Equip it in your loadout's Spectator Tag slot.`;

/** The Chat Bubbles on sale, at the prices of chat-bubbles.ts. */
export const BUBBLE_STOCK_ITEMS: readonly CatalogItemDef[] =
	STARTER_BUBBLES.flatMap((bubble, i) => {
		const fields = starterItemFields(bubble);
		return bubble.price > 0
			? [
					{
						description: `Says "${bubble.phrase}" above your head and in chat when you use it with !cb. Equip it in a Chat Bubble slot of your loadout.`,
						function: fields.function,
						image: TITLE_ITEM_IMAGE,
						legacyId: BUBBLE_FIRST_ID + i,
						name: fields.name,
						price: bubble.price,
						quality: bubble.quality,
						type: bubble.type,
					},
				]
			: [];
	});

/**
 * Adds the text items the catalog is missing. A Chat Bubble that is there
 * under another id (scripts/chat-bubbles-seed.ts writes none) counts as there.
 * Returns how many were added; 0 once all are in.
 */
export async function ensureTextItemStock(): Promise<number> {
	const seeded = await StoreItemModel.find(
		{
			function: { $in: BUBBLE_STOCK_ITEMS.map((i) => i.function) },
			type: "Chat Bubble",
		},
		{ function: 1 }
	).lean();
	const have = new Set(seeded.map((d) => d.function));
	return ensureReleasedItems([
		...TEXT_STOCK_ITEMS,
		...BUBBLE_STOCK_ITEMS.filter((i) => !have.has(i.function)),
	]);
}

/**
 * The Spectator Tags already in the catalog say that they replace *SPEC*. Only
 * the exact old text is replaced, so a staff edit stays. Returns how many items
 * changed.
 */
export async function fixSpectatorTagText(): Promise<number> {
	const tags = TEXT_STOCK_ITEMS.filter((i) => i.type === "Spectator Tag");
	const results = await Promise.all(
		tags.map((tag) => {
			const text = tag.function.slice(tag.function.indexOf("|") + 1);
			return StoreItemModel.updateMany(
				{ description: oldSpectatorTagText(text), function: tag.function },
				{ $set: { description: tag.description } }
			);
		})
	);
	const changed = results.reduce((sum, r) => sum + r.modifiedCount, 0);
	if (changed > 0) {
		invalidateStoreCatalog();
	}
	return changed;
}

// The preview item of each item shape the API sends. Fields a shape does not
// carry stay unset, so the card reads them from the catalog by `itemId`.
import type { ItemDef } from "@hype/contracts/inventory";
import type { MarketItem } from "@hype/contracts/market";

import type { PreviewItem } from "./preview-data";

/** An item definition, or an inventory copy (with its level and count). */
export const fromItemDef = (
	item: ItemDef & { count?: number; level?: number | null }
): PreviewItem => ({
	count: item.count ?? null,
	description: item.description,
	function: item.function,
	image: item.image,
	itemId: item.itemId,
	level: item.level ?? null,
	levelRange: item.levelRange ?? null,
	limited: item.limited,
	name: item.name,
	quality: item.quality,
	type: item.type,
	typeExplanation: item.typeExplanation ?? null,
});

/**
 * A market, trade or shop item: `id` is the item definition, `effect` is
 * set only for text items, so other functions (dyes, sounds) come from the
 * catalog.
 */
export const fromMarketItem = (
	item: Pick<MarketItem, "id" | "name" | "quality" | "image" | "type"> & {
		description?: string | null;
		effect?: string | null;
	}
): PreviewItem => ({
	description: item.description ?? undefined,
	function: item.effect ?? undefined,
	image: item.image,
	itemId: item.id,
	name: item.name,
	quality: item.quality,
	type: item.type || undefined,
});

/** Just what a place knows: name, quality, picture and maybe the definition id. */
export const fromBasic = (item: {
	id?: string | null;
	itemId?: string | null;
	image?: string | null;
	name: string;
	quality?: string | null;
	type?: string | null;
}): PreviewItem => ({
	image: item.image ?? null,
	itemId: item.itemId ?? item.id ?? null,
	name: item.name,
	quality: item.quality ?? null,
	type: item.type ?? undefined,
});

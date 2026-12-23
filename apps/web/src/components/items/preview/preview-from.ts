// The preview item of each item shape the API sends. Fields a shape does not
// carry stay unset, so the card reads them from the catalog by `itemId`.
import type { BountyHead } from "@hype/contracts/bounty-head";
import type { ItemDef } from "@hype/contracts/inventory";
import type { ItemPaint } from "@hype/contracts/item-paint";
import type { MarketItem } from "@hype/contracts/market";
import type { UnusualEffectView } from "@hype/contracts/unusual-effects";

import type { PreviewItem } from "./preview-data";

/** An item definition, or an inventory copy (with its level, count, paint and effect). */
export const fromItemDef = (
	item: ItemDef & {
		count?: number;
		head?: BountyHead | null;
		level?: number | null;
		paint?: ItemPaint | null;
		unusual?: UnusualEffectView | null;
	}
): PreviewItem => ({
	count: item.count ?? null,
	description: item.description,
	function: item.function,
	head: item.head ?? null,
	image: item.image,
	itemId: item.itemId,
	level: item.level ?? null,
	levelRange: item.levelRange ?? null,
	limited: item.limited,
	name: item.name,
	paint: item.paint ?? null,
	quality: item.quality,
	type: item.type,
	typeExplanation: item.typeExplanation ?? null,
	unusual: item.unusual ?? null,
});

/**
 * A market, trade or shop item: `id` is the item definition, `effect` is
 * set only for text items and TF2's own sounds, so other functions (dyes,
 * other sounds) come from the catalog.
 */
export const fromMarketItem = (
	item: Pick<MarketItem, "id" | "name" | "quality" | "image" | "type"> & {
		description?: string | null;
		effect?: string | null;
		unusual?: UnusualEffectView | null;
	}
): PreviewItem => ({
	description: item.description ?? undefined,
	function: item.effect ?? undefined,
	image: item.image,
	itemId: item.id,
	name: item.name,
	quality: item.quality,
	type: item.type || undefined,
	unusual: item.unusual ?? null,
});

/** Just what a place knows: name, quality, picture and maybe the definition id. */
export const fromBasic = (item: {
	id?: string | null;
	itemId?: string | null;
	image?: string | null;
	name: string;
	quality?: string | null;
	type?: string | null;
	/** Public function of a text item. */
	effect?: string | null;
}): PreviewItem => ({
	function: item.effect ?? undefined,
	image: item.image ?? null,
	itemId: item.itemId ?? item.id ?? null,
	name: item.name,
	quality: item.quality ?? null,
	type: item.type ?? undefined,
});

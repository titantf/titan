// One item as every place hands it to its tile, its picture and its preview
// card (#1621). The API sends an item and, for a copy, the copy's own fields
// (@hype/contracts/item-copy) next to it; `shownItem` carries all of them, so
// no place drops an effect, a level or a gift on the way. A field an item does
// not carry stays unset, and the card reads it from the catalog by its id.
import type { ItemCopyView } from "@hype/contracts/item-copy";
import type { ItemPaint } from "@hype/contracts/item-paint";
import type { ItemLevelRange } from "@hype/contracts/item-schema";
import { petCopyPicture } from "@hype/contracts/pets/picture";

import { asPresent, insideOf } from "../present";
import type { ShownItem, Tf2PreviewItem } from "./preview-data";

/** An item of any API answer: a definition, a copy, a listing, a stake. */
export interface SiteItem extends Omit<ItemCopyView, "paint"> {
	/** The colour of a drawn title whose name does not say it (#1715). */
	color?: string | null;
	/** `name` with its colour codes, when it has any (#1534). */
	colouredName?: string;
	/** Copies held, when the place showing it knows. */
	count?: number | null;
	description?: string | null;
	/** `function` of the items whose function is public, as lists send it. */
	effect?: string | null;
	function?: string | null;
	/** The definition where there is no `itemId`; else the copy or the row. */
	id?: string | null;
	image?: string | null;
	/** Item definition id. Null where no catalog item is behind the picture. */
	itemId?: string | null;
	levelRange?: ItemLevelRange | null;
	limited?: boolean | null;
	name: string;
	paint?: ItemPaint | null;
	quality?: string | null;
	/** A TF2 item from the TF2 builder. */
	tf2?: Tf2PreviewItem | null;
	type?: string | null;
	typeExplanation?: string | null;
}

/** What the copy has besides its definition, null where it has none. */
const copyFields = (item: SiteItem) => ({
	customName: item.customName ?? null,
	customText: item.customText ?? null,
	gift: item.gift ?? null,
	head: item.head ?? null,
	level: item.level ?? null,
	opensAt: item.opensAt ?? null,
	paint: item.paint ?? null,
	pet: item.pet ?? null,
	serial: item.serial ?? null,
	shiny: item.shiny,
	strange: item.strange ?? null,
	styles: item.styles ?? null,
	titleSize: item.titleSize ?? null,
	unusual: item.unusual ?? null,
	wear: item.wear ?? null,
});

/**
 * `site` as its picture and its card show it: a wrapped copy as the present,
 * with the item inside for the player who wrapped it.
 */
export function shownItem(site: SiteItem): ShownItem {
	const item = asPresent(site);
	const inside = insideOf(site);
	return {
		...copyFields(item),
		color: item.color ?? null,
		colouredName: item.colouredName,
		count: item.count ?? null,
		description: item.description ?? undefined,
		function: item.function ?? item.effect ?? undefined,
		// A pet is drawn in the skin this copy has (#6996).
		image: item.pet ? petCopyPicture(item.pet) : (item.image ?? null),
		inside: inside ? shownItem(inside) : undefined,
		// With an `itemId` field, `id` is the copy or the row, not the item.
		itemId: item.itemId === undefined ? (item.id ?? null) : item.itemId,
		levelRange: item.levelRange,
		limited: item.limited ?? null,
		name: item.name,
		quality: item.quality ?? null,
		tf2: item.tf2 ?? null,
		type: item.type || undefined,
		typeExplanation: item.typeExplanation ?? null,
	};
}

// The names from before there was one item shape. They go with the last place
// that uses them (#1621).
export const fromItemDef = shownItem;
export const fromMarketItem = shownItem;
export const fromBasic = shownItem;

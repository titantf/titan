// TF2 items as items of the site's shared item picker (#937): a Steam
// backpack copy for the Has side, a catalog item for the Wants side. The
// picker's filters read the quality, kind and classes from these.

import {
	type CatalogItem,
	type CatalogKind,
	type OwnedItem,
	QUALITY_NAMES,
	type Quality,
} from "@hype/contracts/tf2-trading";

import type { PickerItem } from "@/components/items/picker/item-picker";

const KIND_NAMES: Readonly<Record<CatalogKind, string>> = {
	cosmetic: "Cosmetic",
	crate: "Crate",
	key: "Key",
	metal: "Metal",
	taunt: "Taunt",
	tool: "Tool",
	warpaint: "War Paint",
	weapon: "Weapon",
};

/** "scout" to "Scout": every TF2 class name is its id, capitalised. */
const classNames = (classes: readonly string[]): string[] =>
	classes.map((id) => id.charAt(0).toUpperCase() + id.slice(1));

export interface BackpackPickerItem extends PickerItem {
	owned: OwnedItem;
}

/** A backpack copy; one Steam will not trade is listed but cannot be picked. */
export const backpackItem = (owned: OwnedItem): BackpackPickerItem => ({
	blocked: owned.tradable ? null : "Steam does not let this copy be traded.",
	classes: classNames(owned.classes),
	id: owned.assetId,
	image: owned.iconUrl,
	name: owned.name,
	owned,
	quality: owned.spec.quality ? QUALITY_NAMES[owned.spec.quality] : "",
	tradable: owned.tradable,
	// Gems, not cents: one unit for the whole backpack is all a sort needs.
	valueCents: owned.price?.gems ?? null,
});

export interface CatalogPickerItem extends PickerItem {
	catalog: CatalogItem;
}

/** A catalog item in the quality the trader wants (or any quality). */
export const catalogItem = (
	catalog: CatalogItem,
	quality: Quality | ""
): CatalogPickerItem => ({
	catalog,
	classes: classNames(catalog.classes),
	id: String(catalog.defindex),
	image: catalog.iconUrl,
	name: catalog.name,
	quality: quality ? QUALITY_NAMES[quality] : "",
	type: KIND_NAMES[catalog.kind],
});

/**
 * The website's item card, tile and item picker, for the shared composers,
 * post text (#1429) and the items of a feed post (#840). They need the site's
 * item pictures and catalog, which Titan Desktop does not have: without them
 * an item in a text is a plain link card, a post's items are plain pictures,
 * and the composers have no item tool.
 */

import type { ItemTarget } from "@hype/contracts/item-mentions";
import type { ComponentType } from "react";

/** An item in a text, as the server read it with the page. */
export interface ItemCardProps {
	/** Its colour or text, for the items drawn from it (a name tag); or "". */
	fn: string;
	/** The page it opens: a copy, a shop, the market or the catalog. */
	href: string;
	/** The item's definition; empty when the text may not say (a present). */
	id: string;
	image: string;
	name: string;
	quality: string;
	type: string;
}

export interface PickedItem {
	name: string;
	target: ItemTarget;
}

export interface TextItemPickerProps {
	onOpenChange: (open: boolean) => void;
	onPick: (item: PickedItem) => void;
	open: boolean;
}

export interface ItemSlots {
	Card: ComponentType<ItemCardProps>;
	Picker: ComponentType<TextItemPickerProps>;
	/** The item's picture in the item frame, for a link around it. */
	Tile: ComponentType<ItemCardProps>;
}

let current: ItemSlots | null = null;

export const itemSlots = (): ItemSlots | null => current;

/** Once, before the first page renders. */
export function setItemSlots(next: ItemSlots) {
	current = next;
}

/**
 * The website's item card, tile and item picker, for the shared composers,
 * post text (#1429) and the items of a feed post (#840). They need the site's
 * item pictures and catalog, which Titan Desktop does not have: without them
 * the items of a text and of a post have the plain tile
 * (components/items/plain-tile.tsx), and the composers have no item tool.
 */

import type { ItemCopyView } from "@hype/contracts/item-copy";
import type { ItemTarget } from "@hype/contracts/item-mentions";
import type { ComponentType } from "react";

/**
 * An item in a text or a post, as the server read it with the page, with what
 * the copy has when it is about one that the reader may see (#1621).
 */
export interface ItemCardProps extends ItemCopyView {
	/** `name` with its colour codes, when it has any (#1534). */
	colouredName?: string;
	/** How many of it, when a post is about several (#840). */
	count?: number;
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

/** The tile fills its box; `size` is about how wide that is, in CSS pixels. */
export interface ItemTileProps extends ItemCardProps {
	/** On the first screen: its picture loads before the others. */
	priority?: boolean;
	size: number;
}

/** What a TF2 item of a trade post has on it (#5071). */
export interface Tf2TileLook {
	/** The name of its unusual effect. */
	effect?: string;
	festive?: boolean;
	killstreak?: boolean;
	/** Its quality, and what else its name does not say. */
	notes?: readonly string[];
	/** The paint on it, as 0xRRGGBB. */
	paint?: number;
}

/** A TF2 item of a feed post: it has a picture and a card, and no page. */
export interface Tf2TileProps {
	count?: number;
	image: string;
	/** Its name, with how many of it when several. */
	label: string;
	look?: Tf2TileLook;
	/** The item's quality colour. */
	tone?: string | null;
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
	/** A TF2 item's picture, a button that opens its card. */
	Tf2Tile: ComponentType<Tf2TileProps>;
	/** The item's picture in the item frame, for a link around it. */
	Tile: ComponentType<ItemTileProps>;
}

let current: ItemSlots | null = null;

export const itemSlots = (): ItemSlots | null => current;

/** Once, before the first page renders; null in a test of Titan Desktop. */
export function setItemSlots(next: ItemSlots | null) {
	current = next;
}

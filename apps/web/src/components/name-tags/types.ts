// Name tags around a player's name: one in front, one after. The shared
// shapes and slot ids live in @hype/contracts/name-tags; this file adds what
// the loadout editor holds while the player picks. Display only: the rules
// live in name-fit.ts.
import type { ItemDef } from "@hype/contracts/inventory";

export {
	NAME_TAG_SLOT,
	type NameSlot,
	type NameTag,
	type NameTags,
} from "@hype/contracts/name-tags";

import type { NameSlot } from "@hype/contracts/name-tags";

const SLOT_LABEL: Record<NameSlot, string> = {
	back: "Tag after name",
	front: "Tag before name",
};

/** The slot's full name. With one slot it is today's "Name Tag". */
export const slotLabel = (slot: NameSlot, hasBackSlot = true): string =>
	hasBackSlot ? SLOT_LABEL[slot] : "Name Tag";

/** Under the tile, beside the name itself. */
const SLOT_SHORT_LABEL: Record<NameSlot, string> = {
	back: "After name",
	front: "Before name",
};

export const slotShortLabel = (slot: NameSlot, hasBackSlot = true): string =>
	hasBackSlot ? SLOT_SHORT_LABEL[slot] : "Name Tag";

/** A name tag item in a slot (`inventoryId` is known when picked from the backpack). */
export type TagItem = Pick<
	ItemDef,
	"function" | "image" | "itemId" | "name" | "quality"
> & { inventoryId?: string };

/** A slot holds a tag, "random" (a favourite tag each time you connect) or nothing. */
export type SlotValue = TagItem | "random" | null;

export type NameSlots = Record<NameSlot, SlotValue>;

/** The player whose name is previewed. */
export interface NameSelf {
	avatar: string;
	level?: number;
	name: string;
	/** Site name colour (Titan+), hex without "#". */
	nameColor?: string | null;
	steamId: string;
}

/** Equipped dyes that colour the in-game line (hex without "#"). */
export interface NameDyes {
	/** Chat Dye: the colour of the message. */
	chat?: string;
	/** Name Dye on BLU. */
	nameBlu?: string;
	/** Name Dye on RED. */
	nameRed?: string;
}

/** The chat prefix in front of the name ("Lvl 42 |"), when it is known. */
export interface ChatPrefix {
	color: string;
	text: string;
}

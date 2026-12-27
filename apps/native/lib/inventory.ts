// Inventory presentation rules shared by the inventory and sell screens.
// Platform-free.

import { consumableKindOf } from "@hype/contracts/consumable-kinds";
import { GIFT_WRAP_FUNCTION } from "@hype/contracts/gift-wrap";
import type { InspectResult, InventoryRow } from "@hype/contracts/inventory";
import type { MoveRefusals } from "@hype/contracts/market";
import { PET_EGG_ITEM_TYPE, PET_FOOD_ITEM_TYPE } from "@hype/contracts/pets";
import { isBrokenWear } from "@hype/contracts/weapon-wear";

import { formatCountdown } from "./format";

interface ListableEntry {
	favourite: boolean;
	item?: { wrap?: unknown };
	refusals?: MoveRefusals;
}

/**
 * Why a copy cannot be listed, or null: a favourite (the server answers
 * FAVOURITE), a wrapped present (ITEM_WRAPPED) or an item that cannot be sold
 * on the Marketplace (NOT_TRADABLE).
 */
export function listRefusal(entry: ListableEntry): string | null {
	if (entry.favourite) {
		return "Favourited · unfavourite to sell";
	}
	return entry.item?.wrap
		? "A present · unwrap it on titan.tf to sell"
		: (entry.refusals?.market ?? null);
}

export const canList = (entry: ListableEntry): boolean =>
	listRefusal(entry) === null;

/** What the item page says of an item that is not used up in the app. */
export interface ItemElsewhere {
	/** Label of the button that opens the item on the website; absent: no button. */
	button?: string;
	note: string;
}

type ElsewhereItem = Pick<
	InventoryRow,
	"function" | "opensAt" | "type" | "wear" | "wrap"
>;

/**
 * True while the server refuses everything done with a copy: a present until
 * it is unwrapped (ITEM_WRAPPED), and a broken weapon for good (ITEM_BROKEN).
 */
export const isStuckItem = (
	item: Pick<ElsewhereItem, "wear" | "wrap">
): boolean => Boolean(item.wrap) || isBrokenWear(item.wear);

/**
 * Where an item is used that the app has no action for: on the website, in
 * the game or nowhere. Null when there is nothing to say.
 */
export function itemElsewhere(
	item: ElsewhereItem,
	primary: NonNullable<InspectResult["actions"]>["primary"],
	now: number
): ItemElsewhere | null {
	if (item.wrap) {
		return {
			button: "Unwrap or send on titan.tf",
			note: "This is a wrapped present. You can unwrap it or send it to someone on the website.",
		};
	}
	if (isBrokenWear(item.wear)) {
		return {
			note: "This weapon broke in game. It stays in your inventory, and nothing can be done with it.",
		};
	}
	if (item.opensAt && Date.parse(item.opensAt) > now) {
		return {
			note: `Sealed. It opens in ${formatCountdown(item.opensAt, now)}.`,
		};
	}
	if (primary === "open" || primary === "open-fragment") {
		return {
			button: "Open on titan.tf",
			note: "This item is opened on the website.",
		};
	}
	if (item.type === PET_EGG_ITEM_TYPE) {
		return {
			button: "Hatch on titan.tf",
			note: "Pet Eggs are hatched on the website.",
		};
	}
	if (
		item.type === PET_FOOD_ITEM_TYPE ||
		item.function === GIFT_WRAP_FUNCTION ||
		consumableKindOf(item.type)
	) {
		return {
			button: "Use on titan.tf",
			note: "This item is used on the website.",
		};
	}
	return primary === "in-game" ? { note: "This item is used in-game." } : null;
}

/**
 * Inventory header counts. The backpack has no size limit (`owner.maxSlots`
 * now counts market shelves, see SHELF_RULES), so only items and the copies
 * a game, a giveaway, the lottery or a mystery box holds right now.
 */
export function inventoryCountsLabel(
	summary: { held: number; total: number },
	format: (n: number) => string = String
): string {
	return [
		`${format(summary.total)} ${summary.total === 1 ? "item" : "items"}`,
		`${format(summary.held)} in games`,
	].join(" · ");
}

// The crafting rules as pure functions: which items may go in, which slot
// takes what, and whether a set of picks is still valid. "Fill for me" and
// the craft counts are in fill.ts. The server must check the same rules
// again inside the craft transaction; this is what the page shows before.
import { ITEM_QUALITIES, normalizeQuality } from "@/lib/items";

import type {
	Blueprint,
	BlueprintInput,
	CraftItemDef,
	CraftLock,
	OwnedItem,
} from "./types";

/**
 * Why an item can never be put in, or null when it can. An item with several
 * reasons shows the one that is hardest to undo first.
 */
export function lockOf(item: OwnedItem): CraftLock | null {
	if (item.uncraftable) {
		return "uncraftable";
	}
	if (item.equipped) {
		return "equipped";
	}
	if (item.listed) {
		return "listed";
	}
	if (item.inTrade) {
		return "trade";
	}
	return item.favourite ? "favourite" : null;
}

/** The locks a player can take off (unequip, remove the heart, ...). */
export type FreeableLock = Exclude<CraftLock, "uncraftable">;

/** The lock to take off next, or null when there is none or it stays on. */
export function freeableLock(item: OwnedItem): FreeableLock | null {
	const lock = lockOf(item);
	return lock === "uncraftable" ? null : lock;
}

const LOCK_FLAG = {
	equipped: "equipped",
	favourite: "favourite",
	listed: "listed",
	trade: "inTrade",
} as const satisfies Record<FreeableLock, keyof OwnedItem>;

/** The item without that lock. */
export const freed = (item: OwnedItem, lock: FreeableLock): OwnedItem => ({
	...item,
	[LOCK_FLAG[lock]]: false,
});

/**
 * Types that an "any item" slot never takes: they have blueprints of their
 * own, and grinding a chest or a card by accident would hurt. A slot that
 * names the type or the exact item still takes them.
 */
export const SPECIAL_TYPES: ReadonlySet<string> = new Set([
	"Material",
	"Chest",
	"Trading Card",
	"Battle Pass",
	"Badge",
	"Event Coin",
]);

export const qualityRank = (quality: string | null | undefined): number => {
	const q = normalizeQuality(quality);
	return q ? ITEM_QUALITIES.indexOf(q) : 0;
};

/** Does this item fit the row? (Locks are checked apart, see `lockOf`.) */
export function matches(input: BlueprintInput, item: CraftItemDef): boolean {
	const { itemId, quality, type } = input.match;
	if (itemId) {
		return item.itemId === itemId;
	}
	if (SPECIAL_TYPES.has(item.type) && type !== item.type) {
		return false;
	}
	if (quality && normalizeQuality(quality) !== normalizeQuality(item.quality)) {
		return false;
	}
	return !type || type === item.type;
}

export interface Slot {
	/** Position inside its row, from 0. */
	index: number;
	input: BlueprintInput;
	/** `${input.id}:${index}`, the key of `Picks` and of the craft request. */
	key: string;
	/** Position on the sheet, from 1. */
	number: number;
}

export function slotsOf(blueprint: Blueprint): Slot[] {
	const slots: Slot[] = [];
	for (const input of blueprint.inputs) {
		for (let index = 0; index < input.count; index += 1) {
			slots.push({
				index,
				input,
				key: `${input.id}:${index}`,
				number: slots.length + 1,
			});
		}
	}
	return slots;
}

/** The picked item of each slot, by slot key. */
export type Picks = Record<string, OwnedItem>;

/** Crafts left today, or null when the blueprint has no daily limit. */
export const limitLeft = (
	blueprint: Blueprint,
	craftedToday: Record<string, number>
): number | null =>
	blueprint.dailyLimit === null
		? null
		: Math.max(0, blueprint.dailyLimit - (craftedToday[blueprint.id] ?? 0));

export type SlotIssue =
	| { code: "empty" }
	| { code: "gone" }
	| { code: "locked"; lock: CraftLock }
	| { code: "mismatch" }
	| { code: "repeat" }
	| { code: "not-same" };

/**
 * Checks the picks against the inventory as it is now: an item that was
 * sold, traded, listed, equipped or favourited since it was picked is
 * caught here. `ok` means the blueprint can be crafted with these picks.
 */
export function validatePicks(
	blueprint: Blueprint,
	picks: Picks,
	inventory: readonly OwnedItem[]
): { issues: Record<string, SlotIssue>; ok: boolean } {
	const current = new Map(inventory.map((item) => [item.id, item]));
	const issues: Record<string, SlotIssue> = {};
	const seen = new Set<string>();
	const rowItem = new Map<string, string>();
	const issueOf = (
		input: BlueprintInput,
		picked: OwnedItem | undefined
	): SlotIssue | null => {
		if (!picked) {
			return { code: "empty" };
		}
		const now = current.get(picked.id);
		if (!now) {
			return { code: "gone" };
		}
		const lock = lockOf(now);
		if (lock) {
			return { code: "locked", lock };
		}
		if (!matches(input, now)) {
			return { code: "mismatch" };
		}
		if (seen.has(now.id)) {
			return { code: "repeat" };
		}
		const first = rowItem.get(input.id) ?? now.itemId;
		if (input.same && first !== now.itemId) {
			return { code: "not-same" };
		}
		rowItem.set(input.id, first);
		seen.add(now.id);
		return null;
	};
	for (const slot of slotsOf(blueprint)) {
		const issue = issueOf(slot.input, picks[slot.key]);
		if (issue) {
			issues[slot.key] = issue;
		}
	}
	return { issues, ok: Object.keys(issues).length === 0 };
}

/**
 * The open slot a freed item goes into: `prefer` when it fits there, else
 * the first that takes it. None when it is still locked, is in a slot
 * already, or would break a "same item" row.
 */
export function slotFor(
	blueprint: Blueprint,
	item: OwnedItem,
	picks: Picks,
	inventory: readonly OwnedItem[],
	prefer?: string
): Slot | undefined {
	if (Object.values(picks).some((picked) => picked.id === item.id)) {
		return;
	}
	const rows = inventory.map((row) => (row.id === item.id ? item : row));
	const before = validatePicks(blueprint, picks, rows).issues;
	const open = slotsOf(blueprint).filter((slot) => {
		if (!before[slot.key]) {
			return false;
		}
		const next = { ...picks, [slot.key]: item };
		const after = validatePicks(blueprint, next, rows).issues;
		return !after[slot.key] && Object.keys(after).every((key) => before[key]);
	});
	return open.find((slot) => slot.key === prefer) ?? open[0];
}

/** The result is tradable only if every item that went in was tradable. */
export const resultTradable = (items: readonly { tradable: boolean }[]) =>
	items.every((item) => item.tradable);

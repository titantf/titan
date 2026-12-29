"use client";

import { useState } from "react";

import { isSealedCopy } from "./capsule-time";
import type { ChestOpening } from "./open-chests";
import type { InventoryRow } from "./types";
import { useChestList } from "./use-chest-list";
import { useChestOpening } from "./use-chest-opening";

type ChestRow = Pick<InventoryRow, "id" | "itemId"> &
	Partial<Pick<InventoryRow, "favourite" | "opensAt">>;

/**
 * What an item's window opens: the chest itself, or `count` of its kind. The
 * reel is drawn for the chest in the window either way.
 */
export function kindOpening(chest: ChestRow, count: number): ChestOpening {
	return {
		pick: count === 1 ? { ids: [chest.id] } : { count, itemId: chest.itemId },
		reelChestId: chest.id,
	};
}

/**
 * The first drawn chest that can be opened, of one kind when `itemId` names
 * it. A favourite only when nothing else is drawn, as the server does (#3007).
 */
export function firstToOpen<Row extends ChestRow>(
	items: readonly Row[],
	itemId?: string,
	opened: ReadonlySet<string> = new Set()
): Row | undefined {
	const ready = items.filter(
		(row) =>
			(itemId === undefined || row.itemId === itemId) &&
			!(opened.has(row.id) || isSealedCopy(row))
	);
	return ready.find((row) => !row.favourite) ?? ready[0];
}

/**
 * The next chest to open, of any kind without an `itemId`: a drawn one first,
 * for its reel. Never a Time Capsule that is still sealed (#4272); `kinds`
 * counts none of those.
 */
export function nextOfKind(
	itemId: string | undefined,
	list: {
		items: readonly ChestRow[];
		kinds: readonly { count: number; itemId: string }[];
	},
	opened: ReadonlySet<string>
): ChestOpening | undefined {
	const drawn = firstToOpen(list.items, itemId, opened);
	if (drawn?.favourite) {
		// A chest named by its id opens, favourite or not. By count the server
		// takes a plain one past the drawn page first (#4678).
		return { pick: { count: 1, itemId }, reelChestId: drawn.id };
	}
	if (drawn) {
		return kindOpening(drawn, 1);
	}
	const left = list.kinds.some(
		(kind) => kind.count > 0 && (itemId === undefined || kind.itemId === itemId)
	);
	return left ? { pick: { count: 1, itemId } } : undefined;
}

/**
 * Opening a chest, or several of its kind, from its inspect window (#1335,
 * #1077). "Open another" stays with that kind.
 */
export function useKindOpening(onOpened: () => void) {
	const [itemId, setItemId] = useState<string | null>(null);
	const list = useChestList(itemId !== null);
	const { busy, layer, open } = useChestOpening({
		next: (opened) =>
			itemId === null ? undefined : nextOfKind(itemId, list, opened),
		onOpened,
	});
	return {
		busy,
		layer,
		open: (chest: ChestRow, count: number) => {
			setItemId(chest.itemId);
			open(kindOpening(chest, count));
		},
	};
}

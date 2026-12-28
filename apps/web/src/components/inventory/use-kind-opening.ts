"use client";

import { useState } from "react";

import { isSealedCopy } from "./capsule-time";
import type { ChestOpening } from "./open-chests";
import type { InventoryRow } from "./types";
import { useChestList } from "./use-chest-list";
import { useChestOpening } from "./use-chest-opening";

type ChestRow = Pick<InventoryRow, "id" | "itemId"> &
	Partial<Pick<InventoryRow, "opensAt">>;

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
 * The next chest of `itemId` to open: a drawn one first, for its reel. Never a
 * Time Capsule that is still sealed (#4272); `kinds` counts none of those.
 */
export function nextOfKind(
	itemId: string,
	list: {
		items: readonly ChestRow[];
		kinds: readonly { count: number; itemId: string }[];
	},
	opened: ReadonlySet<string>
): ChestOpening | undefined {
	const drawn = list.items.find(
		(row) => row.itemId === itemId && !(opened.has(row.id) || isSealedCopy(row))
	);
	if (drawn) {
		return kindOpening(drawn, 1);
	}
	const left = list.kinds.find((kind) => kind.itemId === itemId)?.count ?? 0;
	return left > 0 ? { pick: { count: 1, itemId } } : undefined;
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

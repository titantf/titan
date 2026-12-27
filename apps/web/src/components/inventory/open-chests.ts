// What to open: picked chests by id, or "Unbox N" as the next N in list order
// (the page only holds the chests it has drawn, so it cannot name them all),
// of one kind when the pick names it (#1077). The server does the opening as
// one saved job (#1721).
import type { ChestKind } from "@hype/contracts/inventory";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import type { ChestReel, ItemDef } from "./types";

/**
 * Picked chests by id, or the next `count` chests in list order (of one kind
 * when `itemId` is set: "open N of this chest", #1077).
 */
export type ChestPick = { ids: string[] } | { count: number; itemId?: string };

/** What to open, and the chest its reel is drawn for. */
export interface ChestOpening {
	pick: ChestPick;
	/** None: no roll, the pull is shown at once. */
	reelChestId?: string;
}

/**
 * The chests an opening names: the picked ones, and the one its window shows
 * when it opens "the next N" of a kind.
 */
export const openedIds = ({ pick, reelChestId }: ChestOpening): string[] => [
	...("ids" in pick ? pick.ids : []),
	...(reelChestId ? [reelChestId] : []),
];

/** How many chests a pick asks for. */
export const pickSize = (pick: ChestPick): number =>
	"ids" in pick ? pick.ids.length : pick.count;

/**
 * The tiles the reel rolls past. Asked for BEFORE opening, while the chest
 * still exists, and decoration only, so a failure never stops the opening.
 */
export async function reelTiles(chestId: string): Promise<ItemDef[]> {
	const reel = await api
		.get<ChestReel>(`/api/inventory/chests/${chestId}/reel`)
		.catch(() => null);
	return reel?.items ?? [];
}

/** How many of `kind` a typed amount opens (none: one), or why it cannot. */
export function kindAmount(
	text: string,
	kind: Pick<ChestKind, "count">,
	noun = "chest"
): number | string {
	const n = text.trim() === "" ? 1 : Number(text);
	if (!Number.isInteger(n) || n <= 0) {
		return "Enter a whole number greater than 0.";
	}
	if (n > kind.count) {
		return `You only have ${formatNumber(kind.count)} of this ${noun}.`;
	}
	return n;
}

// One tile of an inventory grid (inventory-browser.tsx).
import { FILL_TILE, ItemTile } from "@/components/items/item-tile";
import type { InventoryOwner, InventoryRow } from "./types";

export function InventoryTile({
	grouped,
	leaving,
	onPick,
	owner,
	priority,
	row,
	selected,
}: {
	/** One tile per item, with how many there are. */
	grouped: boolean;
	/** Being sold or deleted by a click, or just gone that way. */
	leaving: boolean;
	onPick: (row: InventoryRow) => void;
	owner: Pick<InventoryOwner, "isOwner"> | undefined;
	priority: boolean;
	row: InventoryRow;
	selected: boolean;
}) {
	return (
		<ItemTile
			// Your own copy, also in the Inventory tab of your profile: its card
			// equips, opens or uses this one and not another of the same item (#4640).
			copyId={owner?.isOwner ? row.id : undefined}
			count={grouped ? row.count : undefined}
			disabled={leaving}
			favourite={row.favourite}
			item={row}
			onClick={() => onPick(row)}
			priority={priority}
			selected={selected}
			{...FILL_TILE}
		/>
	);
}

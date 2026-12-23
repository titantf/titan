import type { InventoryRow } from "@/components/inventory/types";

import { ShareToFeedButton } from "./share-to-feed";

/**
 * "Share to feed" on an item in an inventory: that exact copy, or the item in
 * the catalog when the copy has no number. A wrapped present stays secret.
 */
export function ShareInventoryButton({ item }: { item: InventoryRow }) {
	return item.wrap ? null : (
		<ShareToFeedButton
			className="w-fit"
			name={item.name}
			target={
				item.serial
					? { place: "copy", ref: String(item.serial) }
					: { place: "catalog", ref: item.itemId }
			}
		/>
	);
}

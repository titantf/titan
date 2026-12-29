import type { InventoryRow } from "@/components/inventory/types";
import { WishButton } from "@/components/wishlist/wish-button";

import { ShareToFeedButton } from "./share-to-feed";

/**
 * "Share to feed" on an item in an inventory: that exact copy, or the item in
 * the catalog when the copy has no number. A wrapped present stays secret.
 */
export function ShareInventoryButton({
	item,
	own,
}: {
	item: InventoryRow;
	/** The viewer's own copy: nothing to wish for. */
	own: boolean;
}) {
	return item.wrap ? null : (
		<div className="flex flex-wrap gap-2">
			{own ? null : <WishButton itemId={item.itemId} withLabel />}
			<ShareToFeedButton
				className="w-fit"
				name={item.name}
				target={
					item.serial
						? { place: "copy", ref: String(item.serial) }
						: { place: "catalog", ref: item.itemId }
				}
			/>
		</div>
	);
}

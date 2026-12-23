import { plainText } from "@hype/contracts/colour-codes";
import { cn } from "@hype/ui/lib/utils";
import { HeadStage } from "@/components/bounty-heads/head-art";
import { headLabel } from "@/components/bounty-heads/head-text";
import { itemFrame } from "@/components/items/item-image";
import { ItemImage } from "./item-tile";
import type { InventoryRow } from "./types";

/** The item's picture in its quality frame; a bounty head turns in 3D (#52). */
export function InspectPicture({ item }: { item: InventoryRow }) {
	return (
		<div
			className={cn(
				"item-frame mx-auto flex items-center justify-center p-3",
				item.head ? "size-56" : "size-40"
			)}
			{...itemFrame(item.quality)}
		>
			{item.head ? (
				<HeadStage label={headLabel(item.head)} look={item.head} />
			) : (
				<ItemImage
					alt={plainText(item.name)}
					item={item}
					// The dialog already shows this item in full: no preview card.
					preview={null}
					src={item.image}
				/>
			)}
		</div>
	);
}

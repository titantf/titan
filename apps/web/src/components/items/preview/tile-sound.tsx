import { plainText } from "@hype/contracts/colour-codes";
import { cn } from "@hype/ui/lib/utils";

import { isSoundItemType } from "@/lib/item-sounds";

import { ItemSoundChip } from "./item-sound";
import { type SiteItem, shownItem } from "./preview-from";

/**
 * The play button of a sound item's tile, in the corner of its square picture;
 * nothing for any other item. Place it after the tile's own link or button,
 * never inside one, and give it the picture's place with `className`.
 */
export function TileSound({
	className,
	item,
}: {
	className?: string;
	item: SiteItem;
}) {
	const shown = shownItem(item);
	if (!isSoundItemType(shown.type)) {
		return null;
	}
	return (
		<div
			className={cn("pointer-events-none absolute aspect-square", className)}
		>
			<ItemSoundChip
				className="pointer-events-auto absolute right-1 bottom-1"
				item={shown}
				name={plainText(shown.name)}
			/>
		</div>
	);
}

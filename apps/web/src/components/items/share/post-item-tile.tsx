"use client";

import type { ItemCardProps } from "@/lib/item-slots";

import { ItemThumb } from "../item-thumb";

/**
 * An item under a feed post (#840): the site's item tile, with the item's
 * preview on hover. The link around it names the item.
 */
export function PostItemTile({
	fn,
	id,
	image,
	name,
	quality,
	type,
}: ItemCardProps) {
	return (
		<ItemThumb
			alt={name}
			color={fn || null}
			effect={{ fn, type }}
			image={image}
			preview={
				id ? { function: fn, image, itemId: id, name, quality, type } : false
			}
			quality={quality}
			size={40}
		/>
	);
}

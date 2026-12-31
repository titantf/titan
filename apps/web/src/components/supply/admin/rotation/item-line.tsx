"use client";

import { plainText } from "@hype/contracts/colour-codes";
import type { ReactNode } from "react";
import { QualityTag } from "@/components/items/item-image";
import { ItemTile } from "@/components/items/item-tile";

/** An item as the rotation and daily deals answers name it. */
export interface LineItem {
	id: string;
	image: string;
	name: string;
	quality: string;
	type: string;
}

/** An item's name without colour codes. */
export const itemName = (item: { name: string }): string =>
	plainText(item.name);

/** Picture (opens the item card), name, rarity and type of an item. */
export function ItemLine({
	item,
	children,
}: {
	item: LineItem;
	/** More lines under the rarity. */
	children?: ReactNode;
}) {
	return (
		<div className="flex min-w-0 items-center gap-2.5">
			<ItemTile className="bg-background" item={item} size={40} />
			<div className="min-w-0">
				<p className="wrap-anywhere line-clamp-2 font-medium text-sm">
					{itemName(item)}
				</p>
				<p className="flex flex-wrap items-center gap-x-2 text-muted-foreground text-xs">
					<QualityTag quality={item.quality} />
					<span>{item.type}</span>
				</p>
				{children}
			</div>
		</div>
	);
}

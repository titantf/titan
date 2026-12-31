"use client";

import { type MouseEvent, type PointerEvent, useRef } from "react";

import type { ItemTileProps } from "@/lib/item-slots";

import { ItemTile } from "../item-tile";
import { itemPreviewHandle } from "../preview/handle";

/**
 * An item of a feed post (#840, #1708): the site's item tile, as wide as its
 * box, with the item's preview on hover. The link around it names the item. A
 * finger cannot hover, so a tap opens the preview, which links to the item,
 * and not the item's page. A present has no preview: its tap opens its page.
 */
export function PostItemTile({
	count,
	priority,
	size,
	...item
}: ItemTileProps) {
	const touch = useRef(false);

	const onPointerDown = (event: PointerEvent) => {
		touch.current = event.pointerType === "touch";
	};

	const onClickCapture = (event: MouseEvent<HTMLElement>) => {
		const picture = event.currentTarget.querySelector("[data-item-hover]");
		// biome-ignore lint/suspicious/noUnnecessaryConditions: onPointerDown sets it before the click
		if (touch.current && picture?.id) {
			event.preventDefault();
			itemPreviewHandle.open(picture.id);
		}
		touch.current = false;
	};

	return (
		<span
			className="block"
			onClickCapture={onClickCapture}
			onPointerDownCapture={onPointerDown}
		>
			<ItemTile
				count={count}
				item={{ ...item, function: item.fn }}
				preview={Boolean(item.id)}
				priority={priority}
				size="fill"
				sizes={`${size}px`}
				tooltip={false}
			/>
		</span>
	);
}

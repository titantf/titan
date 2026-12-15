"use client";

// The one item preview card of the page, mounted once in the app's providers.
// Every item picture (ItemHover) opens it with its own item as the payload.
import { HoverCardPrimitive } from "@hype/ui/components/hover-card";

import { ITEM_PREVIEW_ID, itemPreviewHandle } from "./handle";
import { ItemPreviewCard } from "./item-preview-card";

export function ItemPreviewHost() {
	return (
		<HoverCardPrimitive.Root handle={itemPreviewHandle}>
			{({ payload }) => (
				<HoverCardPrimitive.Portal>
					<HoverCardPrimitive.Positioner
						align="start"
						className="isolate z-50"
						collisionPadding={8}
						side="right"
						sideOffset={10}
					>
						<HoverCardPrimitive.Popup
							className="item-tip-popup"
							id={ITEM_PREVIEW_ID}
						>
							{payload ? <ItemPreviewCard item={payload} /> : null}
						</HoverCardPrimitive.Popup>
					</HoverCardPrimitive.Positioner>
				</HoverCardPrimitive.Portal>
			)}
		</HoverCardPrimitive.Root>
	);
}

"use client";

// The one item preview card of the page, mounted once in the app's providers.
// Every item picture (ItemHover) opens it with its own item as the payload.
// On phones it is a bottom drawer instead (item-preview.css, #1041).
import { HoverCardPrimitive } from "@hype/ui/components/hover-card";
import { FLOATING_LAYER } from "@hype/ui/lib/layers";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

import { ItemNowHost } from "@/components/inventory/item-now-host";

import { ItemInspectHost } from "../inspect/item-inspect-host";
import { AddToBookHost } from "../places/add-to-book";
import { ITEM_PREVIEW_ID, itemPreviewHandle } from "./handle";
import { isUnderWindow } from "./hover-press";
import { ItemPreviewCard } from "./item-preview-card";
import { staysHeld } from "./touch-hold";

/** Unseen until its item is read, so it opens whole and never grows (#1621). */
const UNTIL_READ =
	"has-[>[data-filling]]:invisible has-[>[data-filling]]:opacity-0";

export function ItemPreviewHost() {
	const pathname = usePathname();
	// Its picture is gone with the old page (#2631, as profile-hover.tsx).
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new page closes the card.
	useEffect(() => {
		if (itemPreviewHandle.isOpen) {
			itemPreviewHandle.close();
		}
	}, [pathname]);
	return (
		<>
			<HoverCardPrimitive.Root
				handle={itemPreviewHandle}
				onOpenChange={(open, details) => {
					// It is above every window: not for a tile behind one (#1806).
					if (open && isUnderWindow(details.trigger)) {
						details.cancel();
						return;
					}
					if (staysHeld(open, details.reason)) {
						details.cancel();
					}
				}}
			>
				{({ payload }) => (
					<HoverCardPrimitive.Portal>
						<HoverCardPrimitive.Positioner
							align="start"
							className={`${FLOATING_LAYER} item-tip-positioner`}
							collisionPadding={8}
							side="right"
							sideOffset={10}
						>
							<HoverCardPrimitive.Popup
								className={`item-tip-popup scroll-fade-y ${UNTIL_READ}`}
								id={ITEM_PREVIEW_ID}
							>
								{payload ? <ItemPreviewCard item={payload} /> : null}
							</HoverCardPrimitive.Popup>
						</HoverCardPrimitive.Positioner>
					</HoverCardPrimitive.Portal>
				)}
			</HoverCardPrimitive.Root>
			{/* They outlast the card that asked. */}
			<AddToBookHost />
			<ItemNowHost />
			<ItemInspectHost />
		</>
	);
}

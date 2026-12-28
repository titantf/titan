"use client";

// The one item preview card of the page, mounted once in the app's providers.
// Every item picture (ItemHover) opens it with its own item as the payload.
// On phones it is a bottom drawer like every other (#1041, #4582): the box of
// menu-phone.css, the shared handle, a close button and a dimmed page to tap.
import { Button } from "@hype/ui/components/button";
import { DrawerGrip } from "@hype/ui/components/drawer-grip";
import {
	HoverCardBackdrop,
	HoverCardPrimitive,
	isCardBackdrop,
} from "@hype/ui/components/hover-card";
import { FLOATING_LAYER } from "@hype/ui/lib/layers";
import { XIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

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

const close = () => itemPreviewHandle.close();

export function ItemPreviewHost() {
	const pathname = usePathname();
	// Opened by a finger (item-hover.tsx), not by a mouse over the picture.
	const [pressed, setPressed] = useState(false);
	// Its picture is gone with the old page (#2631, as profile-hover.tsx).
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new page closes the card.
	useEffect(() => {
		if (itemPreviewHandle.isOpen) {
			close();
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
						return;
					}
					// The backdrop closes it itself, once the whole tap is over.
					if (!open && isCardBackdrop(details.event.target)) {
						details.cancel();
						return;
					}
					if (open) {
						setPressed(details.reason === "imperative-action");
					}
				}}
			>
				{({ payload }) => (
					<HoverCardPrimitive.Portal>
						{pressed ? <HoverCardBackdrop onPress={close} /> : null}
						<HoverCardPrimitive.Positioner
							align="start"
							className={`${FLOATING_LAYER} item-tip-positioner menu-on-phone`}
							collisionPadding={8}
							side="right"
							sideOffset={10}
						>
							<HoverCardPrimitive.Popup
								className={`item-tip-popup scroll-fade-y ${UNTIL_READ}`}
								data-slot="item-preview-content"
								id={ITEM_PREVIEW_ID}
							>
								{/* The card is dark in both themes. */}
								<DrawerGrip className="dark text-foreground" onDismiss={close}>
									<Button
										className="absolute top-1 right-2"
										onClick={close}
										size="icon-sm"
										variant="ghost"
									>
										<XIcon />
										<span className="sr-only">Close</span>
									</Button>
								</DrawerGrip>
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

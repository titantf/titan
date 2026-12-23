"use client";

import dynamic from "next/dynamic";

import { useOpenedOnce } from "@/components/core/lazy-dialog";

import { lookItemId } from "./shop-filters";

// The item dialog is a chunk of its own, mounted at the first inspect.
const ItemDialog = dynamic(
	() => import("./item-dialog").then((m) => m.ItemDialog),
	{ ssr: false }
);
const SiteShopDialog = dynamic(
	() => import("./site-shop-dialog").then((m) => m.SiteShopDialog),
	{ ssr: false }
);

/** The item or perk the player opened, from a shelf, the grid or the URL. */
export function ShopDialogs({
	inspect,
	look,
	onInspect,
	onLook,
}: {
	inspect: string | null;
	look: string | null;
	onInspect: (id: string | null) => void;
	onLook: (look: string | null) => void;
}) {
	// A look sold for credits is a shop item; a Titan+ perk has its own dialog.
	const lookedItem = lookItemId(look);
	const perk = lookedItem === null ? look : null;
	const perkOpened = useOpenedOnce(perk !== null);
	const inspected = useOpenedOnce(inspect !== null || lookedItem !== null);
	return (
		<>
			{inspected ? (
				<ItemDialog
					itemId={inspect ?? lookedItem}
					onOpenChange={(open) => {
						if (!open) {
							onInspect(null);
							onLook(null);
						}
					}}
					onSelect={onInspect}
				/>
			) : null}
			{perkOpened ? (
				<SiteShopDialog itemRef={perk} onClose={() => onLook(null)} />
			) : null}
		</>
	);
}

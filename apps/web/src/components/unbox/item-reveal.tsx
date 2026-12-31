"use client";

import dynamic from "next/dynamic";
import { type ReactNode, useCallback, useRef, useState } from "react";

import type { RevealItem } from "./item-reveal-card";

/* A chunk of its own, loaded when the first item is bought. */
const ItemRevealLayer = dynamic(
	() => import("./item-reveal-layer").then((m) => m.ItemRevealLayer),
	{ ssr: false }
);

export interface ItemRevealOptions {
	/** A button before Done, e.g. Equip. Pressing it closes the card too. */
	action?: ReactNode;
	item: RevealItem;
	/** One line under the title, e.g. the rolled level and where it went. */
	line?: string;
	/** The big word under the card, e.g. "Bought". */
	title: string;
}

/**
 * The moment an item is bought in the shop or the market (#852; a chest's
 * pull is shown by the inventory's chest-reel/opening-dialog.tsx): the gift
 * card reveal's stage (brand-cards.css `.bcr`) lit in the item's rarity, with
 * the item card turning over on it (ItemRevealCard) and the words coming in
 * under it. Click, Esc or Done
 * closes it. Call `reveal` from a mutation's onSuccess and render `layer`
 * once, outside any dialog (it is portaled to the body).
 */
export function useItemReveal(): {
	reveal: (opts: ItemRevealOptions) => void;
	layer: ReactNode;
} {
	const [shown, setShown] = useState<
		(ItemRevealOptions & { id: number }) | null
	>(null);
	const seq = useRef(0);
	const reveal = useCallback((opts: ItemRevealOptions) => {
		seq.current += 1;
		setShown({ ...opts, id: seq.current });
	}, []);
	const layer = shown ? (
		<ItemRevealLayer
			key={shown.id}
			onClose={() => setShown(null)}
			opts={shown}
		/>
	) : null;
	return { layer, reveal };
}

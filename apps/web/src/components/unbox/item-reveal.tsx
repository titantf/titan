"use client";

import { type ReactNode, useCallback, useRef, useState } from "react";

import { qualityColor } from "@/lib/items";

import {
	ItemRevealCard,
	type RevealItem,
	wantsCalmMotion,
} from "./item-reveal-card";
import { RevealWindow } from "./reveal-window";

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
		<RevealLayer key={shown.id} onClose={() => setShown(null)} opts={shown} />
	) : null;
	return { layer, reveal };
}

function RevealLayer({
	opts,
	onClose,
}: {
	opts: ItemRevealOptions;
	onClose: () => void;
}) {
	const [calm] = useState(wantsCalmMotion);
	return (
		<RevealWindow
			action={opts.action}
			calm={calm}
			line={opts.line}
			onClose={onClose}
			tint={qualityColor(opts.item.quality)}
			title={opts.title}
		>
			<ItemRevealCard calm={calm} item={opts.item} />
		</RevealWindow>
	);
}

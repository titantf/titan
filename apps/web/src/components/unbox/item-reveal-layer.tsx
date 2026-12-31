"use client";

import { useState } from "react";

import { qualityColor } from "@/lib/items";

import type { ItemRevealOptions } from "./item-reveal";
import { ItemRevealCard, wantsCalmMotion } from "./item-reveal-card";
import { RevealWindow } from "./reveal-window";

/** What `useItemReveal` draws: the card in its window, with its words. */
export function ItemRevealLayer({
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

"use client";

import { Skeleton } from "@hype/ui/components/skeleton";
import dynamic from "next/dynamic";
import type { ComponentProps } from "react";

/**
 * ItemPreview for dialogs, loaded when Preview is pressed: the pages that
 * open them (the profile with its inventory) stay within their first-load
 * budget.
 */
export const LazyItemPreview = dynamic(
	() => import("./item-preview").then((m) => m.ItemPreview),
	{
		loading: () => <Skeleton className="mx-auto h-24 w-full rounded-lg" />,
		ssr: false,
	}
);

/**
 * Module level, so it runs once, when the preview opens. The preview grows
 * while its parts load: it is kept in view until the player scrolls or taps.
 * The window's choice of loadout and slot uses it too.
 */
export const bringIntoView = (node: HTMLDivElement | null) => {
	if (!node) {
		return;
	}
	const grown = new ResizeObserver(() =>
		node.scrollIntoView({ block: "nearest" })
	);
	const listening = new AbortController();
	const stop = () => {
		grown.disconnect();
		listening.abort();
	};
	for (const event of ["pointerdown", "wheel", "keydown"]) {
		window.addEventListener(event, stop, {
			passive: true,
			signal: listening.signal,
		});
	}
	grown.observe(node);
	return stop;
};

/**
 * The preview in an item's window. Preview sits below the text, so on a phone
 * the window is scrolled down when it is pressed: it scrolls back up to show
 * the preview, clear of the name and the buttons that stay in place over it.
 * The window can be a flex column, where a preview that hides its
 * overflow would shrink to a strip.
 */
export function WindowItemPreview({
	item,
}: Pick<ComponentProps<typeof LazyItemPreview>, "item">) {
	return (
		<div
			className="min-w-0 shrink-0 scroll-mt-20 scroll-mb-28"
			ref={bringIntoView}
		>
			<LazyItemPreview item={item} />
		</div>
	);
}

"use client";

import { useSidebar } from "@hype/ui/components/sidebar/provider";
import { useSyncExternalStore } from "react";

/** From here on "Menu beside the page" has room for its labels (site-looks.css). */
const DOCK_WIDE = "(min-width: 90rem)";
const LOOKS = ["data-quiet", "data-nav-dock", "data-full-width"];

function subscribe(listener: () => void) {
	const looks = new MutationObserver(listener);
	looks.observe(document.documentElement, { attributeFilter: LOOKS });
	const wide = window.matchMedia(DOCK_WIDE);
	wide.addEventListener("change", listener);
	return () => {
		looks.disconnect();
		wide.removeEventListener("change", listener);
	};
}

/** The two looks that have no icon column (`--rail-stays`, site-looks.css). */
function lookStays(): boolean {
	const html = document.documentElement;
	if (html.hasAttribute("data-quiet")) {
		return true;
	}
	return (
		html.hasAttribute("data-nav-dock") &&
		!html.hasAttribute("data-full-width") &&
		window.matchMedia(DOCK_WIDE).matches &&
		document.querySelector("[data-shell] [data-shell-wide]") === null
	);
}

/**
 * Whether the rail stands open: the player keeps it open, or the look always
 * shows its labels. A rail that opens only under the pointer is not that: it
 * leaves the open section's pages shut, so its icons stand without a gap
 * (titan#6241). The server knows the cookie, not the looks; the styles
 * (`data-auto`, src/rail.css) draw every case right from the first paint.
 */
export function useRailStays(): boolean {
	const { open } = useSidebar();
	const look = useSyncExternalStore(subscribe, lookStays, () => false);
	return open || look;
}

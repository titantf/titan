"use client";

import { preload } from "react-dom";

/**
 * Asks for a picture that only a stylesheet or a CSS background names, so it
 * loads with the HTML. A client component on purpose: `preload` in a server
 * component lands in the page's data at its end, not in the head, so the
 * browser reads it after every script (#1459).
 */
export function EarlyPicture({
	media,
	src,
}: {
	/** The screens that show it, when others show another picture or none. */
	media?: string;
	src: string;
}) {
	preload(src, { as: "image", fetchPriority: "high", media });
	return null;
}

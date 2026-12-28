import type { MouseEvent } from "react";

/** A modified click opens the link itself (a new tab or window). */
export const isPlainClick = (event: MouseEvent) =>
	event.button === 0 &&
	!(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);

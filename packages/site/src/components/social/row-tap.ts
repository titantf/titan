import type { MouseEvent } from "react";

/** Taps on these do their own thing, not open the row. */
const OWN_TAP =
	"a,button,input,textarea,label,video,audio,iframe,summary,[role=button],[role=menu],[role=menuitem],[role=dialog],[data-comment-actions]";

/**
 * A tap on a row that opens its page (a comment, a reply on a profile), not on
 * a link, a button or a picture in it, and not the end of selecting text.
 */
export function isRowTap(e: MouseEvent<HTMLElement>): boolean {
	const target = e.target as Element;
	// A menu or dialog of the row is a portal: its clicks bubble here too.
	return (
		e.currentTarget.contains(target) &&
		!target.closest(OWN_TAP) &&
		!window.getSelection()?.toString()
	);
}

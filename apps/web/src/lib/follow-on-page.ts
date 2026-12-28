import type { MouseEvent } from "react";

/** The place (`#comment-<id>`) that `href` names on the page `here`, or "". */
export function placeOnPage(href: string, here: string): string {
	const at = new URL(here);
	const to = new URL(href, at);
	return to.origin === at.origin &&
		to.pathname === at.pathname &&
		to.search === at.search
		? to.hash
		: "";
}

/**
 * A plain click on a link to a place on the page that is open: Next.js only
 * changes the address then, and raises no event, so a list that has to load,
 * unfold or open the place never hears of it. This raises `hashchange`, as the
 * browser does for a link of its own. Any other click is left to the link.
 */
export function followOnPage(event: MouseEvent, href: string): void {
	const place = placeOnPage(href, window.location.href);
	if (
		!place ||
		event.button !== 0 ||
		event.altKey ||
		event.ctrlKey ||
		event.metaKey ||
		event.shiftKey
	) {
		return;
	}
	event.preventDefault();
	if (window.location.hash !== place) {
		window.history.pushState(null, "", href);
	}
	document.getElementById(place.slice(1))?.scrollIntoView();
	window.dispatchEvent(new HashChangeEvent("hashchange"));
}

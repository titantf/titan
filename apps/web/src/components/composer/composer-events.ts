/*
 * Asks the page's floating composer (composer-root.tsx) to switch to Reply
 * and take the focus: a comment's Reply button and the post's comment button
 * use it. A window event, so the feed's post card needs no composer code.
 */
export const COMPOSER_REPLY_EVENT = "hype:composer-reply";

/** True when this page has a floating composer to answer the request. */
export function hasFloatingComposer(): boolean {
	return (
		typeof document !== "undefined" &&
		document.querySelector("[data-floating-composer]") !== null
	);
}

export function requestComposerReply(): void {
	if (typeof window !== "undefined") {
		window.dispatchEvent(new Event(COMPOSER_REPLY_EVENT));
	}
}

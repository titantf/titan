// While the next page is on its way (titan#4584), the figures of the page the
// player leaves stand still and load nothing more. On a phone they kept the
// processor so busy that the next page, long there, could not be drawn. The
// site marks <html> with `data-leaving` from the tap until that page is there
// (apps/web/src/lib/navigation-watch.ts), so a figure on it is never held up.

const MARK = "data-leaving";

/** The player leaves the page on the screen. */
export function isLeaving(): boolean {
	return (
		typeof document !== "undefined" &&
		document.documentElement.hasAttribute(MARK)
	);
}

/** Resolves once no page is being left: at once when none is. */
export function untilStaying(): Promise<void> {
	if (!isLeaving()) {
		return Promise.resolve();
	}
	return new Promise((resolve) => {
		const observer = new MutationObserver(() => {
			if (!isLeaving()) {
				observer.disconnect();
				resolve();
			}
		});
		observer.observe(document.documentElement, { attributeFilter: [MARK] });
	});
}

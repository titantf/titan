/** How long the browser may take to leave for the payment page. */
export const LEAVE_MS = 10_000;

/**
 * Goes to the payment page. `onStayed` runs when this page is still here
 * after `LEAVE_MS`: the launcher opens the payment in the browser and keeps
 * the page, and Back may show the page as it was (#6159). Until then a second
 * press belongs to the first.
 */
export function leaveForPayment(
	url: string,
	onStayed: () => void,
	go: (url: string) => void = (to) => window.location.assign(to)
): void {
	go(url);
	setTimeout(onStayed, LEAVE_MS);
}

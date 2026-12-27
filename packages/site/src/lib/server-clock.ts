/**
 * titan.tf's time on a PC whose clock is wrong. How long somebody waited in the
 * queue and how long a place is kept are times of the server: with a clock that
 * is minutes off, the bars said "0:00" for ever or that the place was gone.
 *
 * An answer says when it was made (`Date`). Only one that no cache kept counts:
 * the answer to a mutation, or one marked `no-store`, as the queue's are.
 */

/** Less is the way of the answer, and `Date` has whole seconds only. */
const TOO_SMALL_MS = 5000;

let ahead = 0;

/** Learns from an answer of the API that has just come in. */
export function learnServerClock(
	headers: Pick<Headers, "get">,
	mutation: boolean,
	now = Date.now()
): void {
	const kept = !(
		mutation || headers.get("cache-control")?.includes("no-store")
	);
	const date = Date.parse(headers.get("date") ?? "");
	if (kept || Number.isNaN(date)) {
		return;
	}
	const difference = date - now;
	ahead = Math.abs(difference) < TOO_SMALL_MS ? 0 : difference;
}

/** How far titan.tf's clock is ahead of this one, in ms; 0 when they agree. */
export const serverAhead = (): number => ahead;

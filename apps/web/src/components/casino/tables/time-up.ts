/**
 * Two answers never give exactly the same clock offset. Up to this much time
 * that comes back is only that, and does not open a table again.
 */
export const OFFSET_NOISE_MS = 1000;

/**
 * Tells when the `left` ms of a round are up. Also tells when they are not:
 * before the first answer the time is counted with the clock of the device,
 * and one that is fast says "over" while there is time left (#6058).
 */
export function watchTimeUp(
	left: number,
	tell: (isOver: boolean) => void
): () => void {
	if (left > OFFSET_NOISE_MS) {
		tell(false);
	}
	const timer = setTimeout(() => tell(true), Math.max(0, left));
	return () => clearTimeout(timer);
}

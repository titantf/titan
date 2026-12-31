// How a stepper is cut (#5177): one segment for each thing to do, or for each
// unit of a small count. A large count has no segments: it is one smooth bar.

/** Up to this many units, a count has a segment for each. */
export const SEGMENTS_MAX = 10;

export interface Segment {
	done: boolean;
	id: string;
	/** What counts now: how far it is, 0 to 1. Null: its turn is still to come. */
	share: number | null;
}

/** One of several things to do. Without a count it is only done or not. */
export interface Part {
	count: { have: number; need: number } | null;
	done: boolean;
	id: string;
}

export const shareOf = (have: number, need: number): number =>
	need > 0 ? Math.min(1, Math.max(0, have / need)) : 0;

/** The same in words: 0 to 100, and 100 only when it is all there. */
export const percentOf = (have: number, need: number): number =>
	need > 0 ? Math.floor(Math.min(100, Math.max(0, (have * 100) / need))) : 0;

/**
 * One segment for each part, in their own order. Every open part with some
 * progress shows it; when none has any, the first open one is up next.
 */
export function partSegments(parts: readonly Part[]): Segment[] {
	const shares = parts.map(({ count, done }) =>
		count && !done ? shareOf(count.have, count.need) : 0
	);
	const started = shares.some((share) => share > 0);
	const next = started ? -1 : parts.findIndex(({ done }) => !done);
	return parts.map(({ done, id }, i) => {
		const share = shares[i] ?? 0;
		return { done, id, share: share > 0 || i === next ? share : null };
	});
}

/** One segment for each unit of a small count, or null for a smooth bar. */
export function countSegments(have: number, need: number): Segment[] | null {
	if (!Number.isInteger(need) || need < 1 || need > SEGMENTS_MAX) {
		return null;
	}
	const at = shareOf(have, need) * need;
	const full = Math.floor(at);
	return Array.from({ length: need }, (_, i) => ({
		done: i < full,
		id: String(i),
		share: i === full ? at - full : null,
	}));
}

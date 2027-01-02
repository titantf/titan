// How a timeline is cut (#5177, #7003): one stage for each thing to do, for
// each unit of a small count, or for each amount that pays something. A large
// count has no stages: it is one smooth bar. For the site and both apps.

/**
 * - done: finished (a tick).
 * - current: counting now (a ring that fills with its progress).
 * - next: open, nothing counted yet, or after the current step in a sequence
 *   (an empty circle).
 * - locked: not open yet, by date or behind another pack (a lock).
 */
export type StepState = "done" | "current" | "next" | "locked";

/** Each state for screen readers. */
export const STATE_WORDS: Record<StepState, string> = {
	current: "in progress",
	done: "done",
	locked: "locked",
	next: "not started",
};

/** Up to this many units, a count has a stage for each. */
export const SEGMENTS_MAX = 10;

export interface Segment {
	/** A milestone: larger. The last one always is. */
	big?: boolean;
	done: boolean;
	id: string;
	/** Not open yet. */
	locked?: boolean;
	/** Its number, for a timeline with numbers. */
	mark?: number;
	/** The current one is a stage reached, not one being worked on. */
	reached?: boolean;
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

export const segmentState = ({ done, locked, share }: Segment): StepState => {
	if (done) {
		return "done";
	}
	if (locked) {
		return "locked";
	}
	return share === null ? "next" : "current";
};

/**
 * The tiers 1 to `max` of a pass, of which `tier` is the one reached and
 * `share` (0 to 1) the way to the next. Null: nothing is under way.
 */
export const tierSegments = (
	tier: number,
	max: number,
	share: number | null,
	isBig: (tier: number) => boolean = () => false
): Segment[] =>
	Array.from({ length: max }, (_, i) => {
		const mark = i + 1;
		const here = mark === tier && tier < max && share !== null;
		return {
			big: isBig(mark),
			done: mark <= tier && !here,
			id: String(mark),
			mark,
			reached: here,
			share: here || (tier === 0 && mark === 1) ? share : null,
		};
	});

/**
 * The stages a narrow place has room for: those around the current one, and
 * the last, which says how many there are. `before` and `gap` mark where some
 * are left out.
 */
export function foldSegments(
	segments: readonly Segment[],
	room: number
): { before: boolean; gap: boolean; shown: readonly Segment[] } {
	const n = segments.length;
	if (n <= room) {
		return { before: false, gap: false, shown: segments };
	}
	const open = segments.findIndex(({ share }) => share !== null);
	const next = open < 0 ? segments.findIndex(({ done }) => !done) : open;
	const at = next < 0 ? n - 1 : next;
	const width = room - 1;
	const from = Math.max(0, Math.min(at - 1, n - 1 - width));
	const to = from + width;
	return {
		before: from > 0,
		gap: to < n - 1,
		shown: [...segments.slice(from, to), ...segments.slice(n - 1)],
	};
}

export interface Level {
	/** Reached, and the last one that is. */
	reached: boolean;
	/** How full the line from it to the next level is, 0 to 1. */
	share: number;
	state: StepState;
}

/**
 * Levels reached at an amount (hours, points, months): the last one reached is
 * the current one, until all are. `lead` is how far the first is.
 */
export function levelsAt(
	needs: readonly number[],
	have: number
): { lead: number; levels: Level[] } {
	const at = needs.filter((need) => have >= need).length - 1;
	const all = at === needs.length - 1;
	return {
		lead: shareOf(have, needs[0] ?? 0),
		levels: needs.map((need, i) => {
			if (i > at) {
				return { reached: false, share: 0, state: "next" };
			}
			if (i < at || all) {
				return { reached: false, share: 1, state: "done" };
			}
			const next = needs[i + 1] ?? need;
			return {
				reached: true,
				share: shareOf(have - need, next - need),
				state: "current",
			};
		}),
	};
}

/** "Stage 2 of 5, done, you are here". */
export function stopWords(
	noun: string,
	n: number,
	total: number,
	{ reached, state }: { reached: boolean; state: StepState }
): string {
	const words = reached ? "done, you are here" : STATE_WORDS[state];
	return `${noun} ${n} of ${total}, ${words}`;
}

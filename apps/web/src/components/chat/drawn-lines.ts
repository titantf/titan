// Which lines of an open channel are on the page while it fills up (#2536).
// All 100 lines at once held a phone up for over a second: the first draw is
// about one screen, the rest follows in small steps, below the reader first,
// then above. Pure helpers (drawn-lines.test.ts); use-drawn-lines.ts applies
// them.
import type { Entry } from "@/components/chat/message-groups";

/** Lines drawn with each step after the first. */
export const DRAW_STEP = 10;
/** Lines above the "New messages" divider in the first draw. */
export const ABOVE_DIVIDER = 3;
/** About the height of one line with its name and time (px). */
const LINE_PX = 70;

/** How many lines at each end are not on the page yet. */
export interface Waiting {
	above: number;
	below: number;
}

export const NONE_WAITING: Waiting = { above: 0, below: 0 };

/** Lines that fill a window this tall. */
export const linesThatFit = (windowHeight: number): number =>
	Math.max(Math.ceil(windowHeight / LINE_PX), DRAW_STEP);

/** Only the newest `fit` lines are drawn. */
export const newestOnly = (total: number, fit: number): Waiting => ({
	above: Math.max(total - fit, 0),
	below: 0,
});

/**
 * The first draw: the newest lines, or the lines at the "New messages"
 * divider when more than `fit` lines are new, because reading starts there.
 */
export function firstDraw(lines: readonly Entry[], fit: number): Waiting {
	const divider = lines.findIndex((line) => line.kind === "marker");
	if (divider < 0 || lines.length - divider <= fit) {
		return newestOnly(lines.length, fit);
	}
	const above = Math.max(divider - ABOVE_DIVIDER, 0);
	return { above, below: Math.max(lines.length - above - fit, 0) };
}

/** One step more: what is below the reader first, then the older lines. */
export function drawMore({ above, below }: Waiting): Waiting {
	return below > 0
		? { above, below: Math.max(below - DRAW_STEP, 0) }
		: { above: Math.max(above - DRAW_STEP, 0), below };
}

/** The lines on the page; the same list once all of them are. */
export const drawnLines = (
	lines: Entry[],
	{ above, below }: Waiting
): Entry[] =>
	above > 0 || below > 0
		? lines.slice(above, Math.max(lines.length - below, above))
		: lines;

// Where the list of a conversation is scrolled to, and what that means for a
// new message (#6671). Its scroller is a reversed column (message-list.tsx):
// at the newest message `scrollTop` is 0, and further up it is below 0.

/** Closer to the newest message than this (px), the reader is there. */
const AT_NEWEST = 40;
/** Scrolled up further than this (px), the way down shows. */
const SCROLLED_UP = 200;

/** At the newest message, a little above it, or well up in the history. */
export type Place = "above" | "newest" | "up";

/** What the scroller needs to know of a message. */
export interface ListLine {
	id: string;
	mine: boolean;
}

export function placeOf(scrollTop: number): Place {
	const away = Math.abs(scrollTop);
	if (away < AT_NEWEST) {
		return "newest";
	}
	return away > SCROLLED_UP ? "up" : "above";
}

/**
 * The messages above `id` in `lines`, which has the newest first. None when
 * `id` is not there: then it is another conversation, or a list read anew.
 */
function newerThan<Line extends ListLine>(
	lines: readonly Line[],
	id: string | undefined
): readonly Line[] {
	const at = lines.findIndex((line) => line.id === id);
	return at > 0 ? lines.slice(0, at) : [];
}

/**
 * Whether the viewer wrote since `id` was the newest message. Somebody else's
 * may have come in with it and be newer still.
 */
export const sentSince = (
	lines: readonly ListLine[],
	id: string | undefined
): boolean => newerThan(lines, id).some((line) => line.mine);

/** How many messages of others came in since `id` was the newest one. */
export const arrivedSince = (
	lines: readonly ListLine[],
	id: string | undefined
): number => newerThan(lines, id).filter((line) => !line.mine).length;

/** Whether the way down shows with `count` new messages below. */
export const showsJump = (place: Place, count: number): boolean =>
	place === "up" || (place === "above" && count > 0);

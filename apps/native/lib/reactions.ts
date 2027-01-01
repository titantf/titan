// Reactions, likes and the emoji picker of the forum screens, without React
// (bun-tested): edits of the cached thread, where the tray stands, the rows of
// the picker and a pick put in at the cursor (#6344, #6345).
import type { ForumComment } from "@hype/contracts/forum";

import { mapListItems } from "./cache";

/** The cached comments with the one called `id`, at any depth, changed. */
export const mapComment = (
	data: unknown,
	id: string,
	change: (comment: ForumComment) => ForumComment
): unknown =>
	mapListItems<ForumComment>(data, (top) => {
		if (top.id === id) {
			return change(top);
		}
		return top.replies.some((reply) => reply.id === id)
			? {
					...top,
					replies: top.replies.map((reply) =>
						reply.id === id ? change(reply) : reply
					),
				}
			: top;
	});

/** The comment as it is once the viewer likes it, or no longer does. */
export const withLike = (
	comment: ForumComment,
	liked: boolean
): ForumComment =>
	comment.liked === liked
		? comment
		: {
				...comment,
				liked,
				likes: Math.max(0, comment.likes + (liked ? 1 : -1)),
			};

/** A place on the screen, in points. */
export interface Box {
	height: number;
	width: number;
	x: number;
	y: number;
}

/** Room between the tray and the edges of the screen, and the button. */
export const TRAY_GAP = 8;

/**
 * Where the reaction tray stands: over `anchor`, or under it where there is no
 * room, and always inside the screen.
 */
export function trayPlace(
	anchor: Box,
	tray: { height: number; width: number },
	screen: { top: number; width: number }
): { left: number; top: number } {
	const over = anchor.y - TRAY_GAP - tray.height;
	const last = screen.width - TRAY_GAP - tray.width;
	return {
		left: Math.max(TRAY_GAP, Math.min(anchor.x, last)),
		top:
			over >= screen.top + TRAY_GAP
				? over
				: anchor.y + anchor.height + TRAY_GAP,
	};
}

/** One button of the picker. */
export interface PickerCell {
	/** The picture of a site emote; a standard emoji is its `key`. */
	image?: string;
	key: string;
	title: string;
}

export interface PickerGroup {
	cells: readonly PickerCell[];
	title: string;
}

/** A line of the picker: the name of a group, or some of its buttons. */
export type PickerRow =
	| { cells: readonly PickerCell[]; key: string }
	| { key: string; title: string };

/** The groups as lines of `columns` buttons; an empty group has none. */
export function pickerRows(
	groups: readonly PickerGroup[],
	columns: number
): PickerRow[] {
	const rows: PickerRow[] = [];
	for (const { cells, title } of groups) {
		if (cells.length === 0) {
			continue;
		}
		rows.push({ key: title, title });
		for (let at = 0; at < cells.length; at += columns) {
			rows.push({
				cells: cells.slice(at, at + columns),
				key: `${title} ${at}`,
			});
		}
	}
	return rows;
}

/**
 * `text` with `piece` in place of what is selected, and where the cursor goes;
 * without a selection it goes to the end. Null when the result is too long:
 * an emoji is never cut in half.
 */
export function insertAt(
	text: string,
	selection: { end: number; start: number } | null,
	piece: string,
	max: number
): { cursor: number; text: string } | null {
	const start = Math.min(selection?.start ?? text.length, text.length);
	const end = Math.max(
		start,
		Math.min(selection?.end ?? text.length, text.length)
	);
	const next = text.slice(0, start) + piece + text.slice(end);
	return next.length > max
		? null
		: { cursor: start + piece.length, text: next };
}

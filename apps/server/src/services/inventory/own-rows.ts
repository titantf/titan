// The game's backpack has one row for the copies of an item that are alike
// (./unusual-stacks.ts). A copy its owner named or described (#1358), or a
// Strange one (#316), is like no other: it has a row of its own, or it would
// never be seen behind an older plain copy, and could be sold in its place.
import type { StrangeView } from "@hype/contracts/strange";

import type { MarkRead } from "./copy-marks";
import { stackKey } from "./unusual-stacks";

/** The marks that make a copy its owner's own. */
interface OwnMarks {
	customName?: unknown;
	customText?: unknown;
	strange?: unknown;
}

/** What the name of a copy is read from, next to its item. */
export interface NamedCopy
	extends Pick<MarkRead, "customName" | "shiny" | "unusual" | "weapon"> {
	strange?: StrangeView | null;
}

/** Filter part: the copies without such a mark (null matches absent too). */
export const NOT_OWN = { customName: null, customText: null, strange: null };

/** Whether a copy that is not wrapped has a row of its own. */
export const isOwnRow = (copy: OwnMarks): boolean =>
	Boolean(copy.customName || copy.customText || copy.strange);

/** The key of a row: its stack, and the copy when the row is of one copy. */
export const rowKey = (stack: string, own: unknown): string =>
	own ? `${stack}:${own}` : stack;

/** The key of the row a copy is in. */
export const rowKeyOf = (
	copy: OwnMarks & {
		_id: unknown;
		itemId: unknown;
		shiny?: boolean | null;
		unusual?: number | null;
	}
): string =>
	rowKey(
		stackKey(copy.itemId, copy.unusual, copy.shiny),
		isOwnRow(copy) ? copy._id : null
	);

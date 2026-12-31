// What the Bookmarks list draws for the ids a signed-out browser keeps.
import type { Listing } from "@hype/contracts/tf2-trading";

import { ApiError } from "@/lib/api-client";

/** One bookmark as the list draws it: the trade, or null when it is gone. */
export interface Kept {
	id: string;
	listing: Listing | null;
}

/** The part of one trade's query the list looks at. */
export interface BookmarkRead {
	data?: Listing;
	error: unknown;
	/** How many times it failed so far; stays while it is tried again. */
	errorUpdateCount: number;
	isPending: boolean;
}

const isGone = (error: unknown) =>
	error instanceof ApiError && error.status === 404;

/**
 * The rows to draw (null while the trades load) and the ids that could not be
 * read. Only a trade the board says is not there is gone: any other failure
 * says nothing about the trade, so it is never offered for removal.
 */
export function keptBookmarks(
	ids: readonly string[],
	reads: readonly BookmarkRead[]
): { failed: string[]; rows: Kept[] | null } {
	const failed: string[] = [];
	const rows: Kept[] = [];
	for (const [index, id] of ids.entries()) {
		const read = reads[index];
		if (!read || (read.isPending && read.errorUpdateCount === 0)) {
			return { failed: [], rows: null };
		}
		if (read.data) {
			rows.push({ id, listing: read.data });
		} else if (isGone(read.error)) {
			rows.push({ id, listing: null });
		} else {
			failed.push(id);
		}
	}
	return { failed, rows };
}

/** Said above the rows that did load. */
export function failedTitle(failed: number, total: number): string {
	if (failed === total) {
		return "Couldn't load your bookmarks";
	}
	return failed === 1
		? "Couldn't load 1 bookmark"
		: `Couldn't load ${failed} bookmarks`;
}

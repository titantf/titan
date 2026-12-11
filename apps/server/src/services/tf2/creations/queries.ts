// Query building shared by every creation list: what a list row fetches, how
// browse filters map to MongoDB, and the cursor paging of each order. Every
// order ends in `_id` and has an index that ends in `_id`
// (packages/db/src/models/tf2-creations.ts).

import type { BrowseSort } from "@hype/contracts/tf2-creations/common";
import {
	CREATION_PAGE_DEFAULT,
	CREATION_PAGE_MAX,
} from "@hype/contracts/tf2-creations/common";
import type { CreationContract } from "@hype/contracts/tf2-creations/creation";
import type { CursorPage } from "@hype/db/lib/pagination";
import {
	cursorFilter,
	cursorPage,
	cursorQuerySchema,
	decodeCursor,
	InvalidCursorError,
} from "@hype/db/lib/pagination";
import { z } from "zod";

import { META_FIELDS } from "./present";

/**
 * `?cursor=&limit=` of every creation list: the platform cursor, smaller
 * pages. Strict: an unknown key is 400.
 */
export const listQuerySchema = cursorQuerySchema
	.extend({
		limit: z.coerce
			.number()
			.int()
			.min(1)
			.max(CREATION_PAGE_MAX)
			.default(CREATION_PAGE_DEFAULT),
	})
	.strict();
export type ListQuery = z.output<typeof listQuerySchema>;

/** One list order: the field it sorts by (highest first, then `_id`). */
export interface ListOrder {
	field: "createdAt" | "saveCount" | "updatedAt";
	/** What the field holds, so a cursor of another order is refused. */
	holds: "date" | "number";
}

export const BROWSE_ORDER: Record<BrowseSort, ListOrder> = {
	new: { field: "createdAt", holds: "date" },
	saves: { field: "saveCount", holds: "number" },
};
/** The owner's own creations: last edited first. */
export const MINE_ORDER: ListOrder = { field: "updatedAt", holds: "date" };
/** Save rows: last saved first. */
export const SAVED_ORDER: ListOrder = { field: "createdAt", holds: "date" };

/**
 * List rows carry the meta fields and only the preview part of the payload.
 * A space separated string, the projection form Mongoose types as the full
 * record: the rows keep every meta field the presenter reads.
 */
export function listProjection(contract: CreationContract): string {
	return [
		...META_FIELDS,
		...contract.previewKeys.map((key) => `payload.${key}`),
	].join(" ");
}

/** Maps the set browse filters to their document paths. */
export function browseFilter(
	filterPaths: Readonly<Record<string, string>>,
	query: Readonly<Record<string, unknown>>
): Record<string, unknown> {
	const filter: Record<string, unknown> = {};
	for (const [key, path] of Object.entries(filterPaths)) {
		const value = query[key];
		if (value !== undefined) {
			filter[path] = value;
		}
	}
	return filter;
}

export function orderSort(order: ListOrder): Record<string, -1> {
	return { [order.field]: -1, _id: -1 };
}

/**
 * The filter for the rows after `cursor` in `order`. A cursor that does not
 * decode, or that was made by a list in another order (a date where this
 * order holds a number), is 400 INVALID_CURSOR.
 */
export function afterCursor(
	order: ListOrder,
	cursor: string | undefined
): Record<string, unknown> {
	if (!cursor) {
		return {};
	}
	const value = decodeCursor(cursor)?.value;
	const fits =
		order.holds === "date"
			? value instanceof Date && !Number.isNaN(value.getTime())
			: typeof value === "number" && Number.isFinite(value);
	if (!fits) {
		throw new InvalidCursorError();
	}
	return cursorFilter(cursor, order.field, -1);
}

/** A fetched row of a list: its id and the fields a list can be ordered by. */
export type OrderedRow = { _id: unknown } & Partial<
	Record<ListOrder["field"], Date | number>
>;

/** Trims the extra row fetched past the page and builds the next cursor. */
export function pageOf<Row extends OrderedRow>(
	rows: Row[],
	limit: number,
	order: ListOrder
): CursorPage<Row> {
	return cursorPage(rows, limit, (row) => {
		const value = row[order.field];
		if (value === undefined) {
			throw new Error(`A list row was fetched without ${order.field}`);
		}
		return { id: row._id, v: value };
	});
}

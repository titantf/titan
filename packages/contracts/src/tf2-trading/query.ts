// Paging fields shared by every list of the trading board, and the helper
// that turns an object schema into one that reads URL search parameters.
// Lists that grow (posts, comments, bookmarks) page by cursor and answer a
// CursorPage; the moderators' report queue is a numbered PageResult, as
// hype's staff tables are.

import { z } from "zod";

import { DEFAULT_LIMIT, MAX_LIMIT, MAX_PAGE } from "../pagination";

/** Rows per page of a board list; deeper lists page on with the cursor. */
export const MAX_BOARD_LIMIT = 50;

/** `?cursor=&limit=`: the cursor is the previous page's nextCursor. */
export const cursorShape = {
	cursor: z.string().min(1).max(512).optional(),
	limit: z.number().int().min(1).max(MAX_BOARD_LIMIT).optional(),
};

/** `?page=&limit=` for the numbered staff queue. */
export const pageShape = {
	limit: z.number().int().min(1).max(MAX_LIMIT).optional(),
	page: z.number().int().min(1).max(MAX_PAGE).optional(),
};

/** A cursor query with its default limit filled in. */
export function cursorWindow(query: { cursor?: string; limit?: number }): {
	cursor: string | undefined;
	limit: number;
} {
	return { cursor: query.cursor, limit: query.limit ?? DEFAULT_LIMIT };
}

/** The answer of a cursor list: `nextCursor` is null on the last page. */
export function cursorPageSchema<T extends z.ZodType>(item: T) {
	return z.object({
		items: z.array(item),
		nextCursor: z.string().nullable(),
	});
}

/** The answer of a numbered list (hype's PageResult). */
export function pageResultSchema<T extends z.ZodType>(item: T) {
	return z.object({
		items: z.array(item),
		limit: z.number().int(),
		page: z.number().int(),
		pages: z.number().int(),
		total: z.number().int(),
	});
}

type Shape = Record<string, z.ZodType>;

const INTEGER_TEXT = /^-?\d+$/u;

/** The base type of a field, under any optional or default wrappers. */
function baseType(schema: z.ZodType): string {
	let current: z.ZodType = schema;
	while (current instanceof z.ZodOptional || current instanceof z.ZodDefault) {
		current = current.unwrap() as z.ZodType;
	}
	return current.def.type;
}

/** URL search parameters are text; give number and boolean fields real values. */
function fromSearchParam(type: string) {
	return (value: unknown): unknown => {
		if (typeof value !== "string") {
			return value;
		}
		const numeric = type === "number" || type === "literal";
		if (numeric && INTEGER_TEXT.test(value)) {
			return Number(value);
		}
		if (type === "boolean" && (value === "true" || value === "false")) {
			return value === "true";
		}
		return value;
	};
}

/**
 * Wraps each field of an object schema so it accepts the text values of URL
 * search parameters ("5", "true"). The field rules stay those of the original
 * schema, so a query and a JSON body share one definition. Unknown keys are
 * refused.
 */
export function searchParamsSchema<T extends Shape>(shape: T) {
	const wrapped: Record<string, z.ZodType> = {};
	for (const [key, field] of Object.entries(shape)) {
		wrapped[key] = z.preprocess(fromSearchParam(baseType(field)), field);
	}
	return z.strictObject(wrapped) as unknown as z.ZodObject<T>;
}

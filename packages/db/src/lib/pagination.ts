/**
 * Pagination standard — server helpers. Response shapes and limits are
 * shared with clients via `@hype/contracts/pagination`:
 * - cursor (default for feeds/lists): `cursorQuerySchema` + `cursorFilter` +
 *   `cursorPage` → `{ items, nextCursor }`;
 * - page (admin tables, numbered pagers): `pageQuerySchema` + `parsePage` +
 *   `pageResult` → `{ items, page, limit, pages, total }`.
 * Never invent another shape (`{ rows }`, `{ data, hasMore }`, …).
 */

import { DomainError } from "@hype/contracts/errors";
import {
	type CursorPage,
	DEFAULT_LIMIT,
	MAX_LIMIT,
	MAX_PAGE,
	type PageResult,
} from "@hype/contracts/pagination";
import { Types } from "mongoose";
import { z } from "zod";

export type { CursorPage, PageResult } from "@hype/contracts/pagination";
export {
	DEFAULT_LIMIT,
	MAX_LIMIT,
	MAX_PAGE,
} from "@hype/contracts/pagination";

/* ---------------------------- page / offset ------------------------------- */

/** zod schema for `?page=&limit=` query strings (coerces strings). */
export const pageQuerySchema = z.object({
	limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
	page: z.coerce.number().int().min(1).max(MAX_PAGE).default(1),
});
export type PageQuery = z.infer<typeof pageQuerySchema>;

export interface PageParams {
	limit: number;
	page: number;
	skip: number;
}

/** Normalise page/limit (clamped) and compute `skip`. */
export function parsePage(
	input: { page?: unknown; limit?: unknown } = {},
	{ defaultLimit = DEFAULT_LIMIT, maxLimit = MAX_LIMIT } = {}
): PageParams {
	const rawPage = Number(input.page);
	const rawLimit = Number(input.limit);
	const page =
		Number.isFinite(rawPage) && rawPage >= 1
			? Math.min(Math.floor(rawPage), MAX_PAGE)
			: 1;
	const limit =
		Number.isFinite(rawLimit) && rawLimit >= 1
			? Math.min(Math.floor(rawLimit), maxLimit)
			: defaultLimit;
	return { limit, page, skip: (page - 1) * limit };
}

export const pageResult = <T>(
	items: T[],
	total: number,
	{ page, limit }: Pick<PageParams, "page" | "limit">
): PageResult<T> => ({
	items,
	limit,
	page,
	pages: Math.max(1, Math.ceil(total / limit)),
	total,
});

/* -------------------------------- cursor ---------------------------------- */
/*
 * Keyset pagination over (sortField, _id). Cursors are opaque base64url JSON.
 * Usage:
 *   const { limit, cursor } = cursorQuerySchema.parse(c.req.query());
 *   const filter = { ...base, ...cursorFilter(cursor, "createdAt", -1) };
 *   const docs = await M.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit + 1).lean();
 *   return cursorPage(docs, limit, (d) => ({ v: d.createdAt, id: d._id }));
 */

export const cursorQuerySchema = z.object({
	cursor: z.string().max(512).optional(),
	limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
});
export type CursorQuery = z.infer<typeof cursorQuerySchema>;

const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;
/** The furthest a `Date` reaches from 1970. No number we sort by is larger. */
const MAX_DATE_MS = 8.64e15;

type CursorValue = string | number | Date;
interface CursorPayload {
	d?: 1;
	id: string;
	v: CursorValue;
}

export function encodeCursor(value: CursorValue, id: unknown): string {
	const payload: CursorPayload =
		value instanceof Date
			? { d: 1, id: String(id), v: value.toISOString() }
			: { id: String(id), v: value };
	return Buffer.from(JSON.stringify(payload)).toString("base64url");
}

export function decodeCursor(
	cursor: string | undefined | null
): { value: CursorValue; id: string } | null {
	if (!cursor) {
		return null;
	}
	try {
		const parsed = JSON.parse(
			Buffer.from(cursor, "base64url").toString("utf8")
		) as Partial<CursorPayload>;
		if (
			typeof parsed.id !== "string" ||
			!OBJECT_ID_RE.test(parsed.id) ||
			(typeof parsed.v !== "string" && typeof parsed.v !== "number")
		) {
			return null;
		}
		const value =
			parsed.d === 1 && typeof parsed.v === "string"
				? new Date(parsed.v)
				: parsed.v;
		// NaN (a date that is none) fails this too; Mongoose would throw on it.
		if (
			typeof value !== "string" &&
			!(Math.abs(Number(value)) <= MAX_DATE_MS)
		) {
			return null;
		}
		return { id: parsed.id, value };
	} catch {
		return null;
	}
}

/** A non-empty cursor that does not decode (corrupted, stale format). */
export class InvalidCursorError extends DomainError {
	constructor() {
		super(400, "INVALID_CURSOR", "Invalid pagination cursor");
		this.name = "InvalidCursorError";
	}
}

/** The cursor's row. Lists sort by a date or a number; text is only an `_id`. */
function cursorRow(cursor: string, field: string) {
	const decoded = decodeCursor(cursor);
	if (!decoded || (field !== "_id" && typeof decoded.value === "string")) {
		throw new InvalidCursorError();
	}
	return decoded;
}

/**
 * Mongo filter selecting documents strictly after the cursor for a sort of
 * `{ [field]: direction, _id: direction }`. Returns `{}` without a cursor;
 * a cursor that does not decode is `400 INVALID_CURSOR` (never silently the
 * first page again, which made infinite lists append duplicates).
 */
export function cursorFilter(
	cursor: string | undefined | null,
	field = "_id",
	direction: 1 | -1 = -1
): Record<string, unknown> {
	if (!cursor) {
		return {};
	}
	const decoded = cursorRow(cursor, field);
	const op = direction === -1 ? "$lt" : "$gt";
	const id = new Types.ObjectId(decoded.id);
	if (field === "_id") {
		return { _id: { [op]: id } };
	}
	return {
		$or: [
			{ [field]: { [op]: decoded.value } },
			{ [field]: decoded.value, _id: { [op]: id } },
		],
	};
}

/**
 * A plain range on the cursor's sort field, to put next to `cursorFilter`.
 * The `$or` alone gives the index no start point, so a hinted index scans
 * every earlier row; with this bound it starts at the cursor.
 */
export function cursorRange(
	cursor: string | undefined | null,
	field: string,
	direction: 1 | -1 = -1
): Record<string, unknown> {
	if (!cursor) {
		return {};
	}
	const decoded = cursorRow(cursor, field);
	return { [field]: { [direction === -1 ? "$lte" : "$gte"]: decoded.value } };
}

/** Pass `limit + 1` fetched docs; trims the extra one and builds `nextCursor`. */
export function cursorPage<T>(
	docs: T[],
	limit: number,
	key: (doc: T) => { v: CursorValue; id: unknown }
): CursorPage<T> {
	const hasMore = docs.length > limit;
	const items = hasMore ? docs.slice(0, limit) : docs;
	const last = items.at(-1);
	if (!(hasMore && last)) {
		return { items, nextCursor: null };
	}
	const { v, id } = key(last);
	return { items, nextCursor: encodeCursor(v, id) };
}

/**
 * Pagination standard (response shapes shared by server, web and native).
 *
 * - Feeds, lists that grow, anything sorted by time → **cursor** pagination:
 *   `?cursor=&limit=` → `CursorPage<T>` = `{ items, nextCursor }`
 *   (`nextCursor: null` = last page). Cursors are opaque strings.
 * - Admin tables / numbered pagers where a total is needed → **page**
 *   pagination: `?page=&limit=` → `PageResult<T>` = `{ items, page, limit, pages, total }`.
 *
 * Server helpers live in `@hype/db/lib/pagination` (`cursorQuerySchema`,
 * `cursorFilter`, `cursorPage`, `pageQuerySchema`, `parsePage`, `pageResult`).
 */

export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;
/** Deep offset pages are expensive (`skip`); anything past this is rejected/clamped. */
export const MAX_PAGE = 10_000;

export interface CursorPage<T> {
	items: T[];
	/** Pass as `?cursor=` for the next page; `null` when there is none. */
	nextCursor: string | null;
}

/**
 * A searchable cursor list: the first page of a search (`?q=` and no cursor)
 * also says how many rows match in all.
 */
export type SearchedPage<T> = CursorPage<T> & { total?: number };

export interface PageResult<T> {
	items: T[];
	limit: number;
	page: number;
	pages: number;
	total: number;
}

export interface CursorQuery {
	cursor?: string;
	limit?: number;
}

export interface PageQuery {
	limit?: number;
	page?: number;
}

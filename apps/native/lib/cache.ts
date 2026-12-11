// Pure helpers for TanStack Query: retry policy and immutable edits of cached
// lists for optimistic updates. Platform-free (bun-tested).
import { ApiError } from "./request";

/** Shape TanStack keeps for `useInfiniteQuery`. */
export interface InfiniteData<P> {
	pageParams: unknown[];
	pages: P[];
}

export interface ItemsPage<T> {
	items: T[];
	nextCursor?: string | null;
}

const RETRYABLE_STATUS = new Set([408, 425, 429]);
const MAX_QUERY_RETRIES = 2;
const MAX_MUTATION_RETRIES = 2;
/** An automatic retry waits at most this long; a longer Retry-After is left to the user. */
const MAX_AUTO_RETRY_WAIT_MS = 10_000;

/** Transient: offline / timeout (no ApiError), 5xx, 408/425/429. */
export function isTransient(error: unknown): boolean {
	if (!(error instanceof ApiError)) {
		return true;
	}
	return error.status >= 500 || RETRYABLE_STATUS.has(error.status);
}

/**
 * Worth retrying automatically: transient, and the server did not ask for a
 * longer pause than an automatic retry would wait (a 429 with
 * `Retry-After: 60` is "slow down", not a blip).
 */
function autoRetryable(error: unknown): boolean {
	if (!isTransient(error)) {
		return false;
	}
	const wait = error instanceof ApiError ? error.retryAfterMs : undefined;
	return wait === undefined || wait <= MAX_AUTO_RETRY_WAIT_MS;
}

/** Reads: retry transient failures twice; 4xx answers are final. */
export const shouldRetryQuery = (failureCount: number, error: unknown) =>
	failureCount < MAX_QUERY_RETRIES && autoRetryable(error);

/**
 * Mutations: retry only transient failures (and `409 IN_PROGRESS`, a
 * concurrent duplicate of the same key). Safe because each attempt reuses
 * its Idempotency-Key, so the server replays instead of acting twice.
 */
export function shouldRetryMutation(failureCount: number, error: unknown) {
	if (failureCount >= MAX_MUTATION_RETRIES) {
		return false;
	}
	if (error instanceof ApiError && error.status === 409) {
		return error.code === "IN_PROGRESS";
	}
	return autoRetryable(error);
}

/**
 * Exponential backoff capped at 8 s, never sooner than the server's
 * `Retry-After` (2 s for `OUTCOME_UNKNOWN`, the window for 429).
 */
export function retryDelay(attempt: number, error?: unknown): number {
	const backoff = Math.min(1000 * 2 ** attempt, 8000);
	const wait = error instanceof ApiError ? error.retryAfterMs : undefined;
	return Math.max(backoff, wait ?? 0);
}

/**
 * Map every item of a cached infinite list; return `null` from `fn` to
 * remove an item. Returns the input unchanged when nothing is cached.
 */
export function mapInfiniteItems<P extends ItemsPage<unknown>>(
	data: InfiniteData<P> | undefined,
	fn: (item: P["items"][number]) => P["items"][number] | null
): InfiniteData<P> | undefined {
	if (!data) {
		return data;
	}
	return {
		...data,
		pages: data.pages.map((page) => ({
			...page,
			items: page.items.flatMap((item) => {
				const next = fn(item);
				return next === null ? [] : [next];
			}),
		})),
	};
}

/** Same as {@link mapInfiniteItems} for a plain `{ items }` response. */
export function mapItems<R extends { items: unknown[] }>(
	data: R | undefined,
	fn: (item: R["items"][number]) => R["items"][number] | null
): R | undefined {
	if (!data) {
		return data;
	}
	return {
		...data,
		items: data.items.flatMap((item) => {
			const next = fn(item);
			return next === null ? [] : [next];
		}),
	};
}

/** Every item of an infinite list, in order (deduplicated by `id`). */
export function flattenPages<T extends { id: string }>(
	data: InfiniteData<{ items: T[] }> | undefined
): T[] {
	const seen = new Set<string>();
	const out: T[] = [];
	for (const page of data?.pages ?? []) {
		for (const item of page.items) {
			if (!seen.has(item.id)) {
				seen.add(item.id);
				out.push(item);
			}
		}
	}
	return out;
}

/**
 * Next page of an offset list (`PageResult`: `{ page, pages }`), as the
 * query values to request it with — null on the last page.
 */
export const nextPageNumber = (page: {
	page: number;
	pages: number;
}): { page: number } | null =>
	page.page < page.pages ? { page: page.page + 1 } : null;

/**
 * Map the rows of a cached list in either shape a screen reads it with: a
 * plain `{ items }` response or an infinite list (`{ pages }`). For edits of
 * queries matched by a key prefix, where both shapes may be cached.
 */
export function mapListItems<T>(
	data: unknown,
	fn: (item: T) => T | null
): unknown {
	if (!data || typeof data !== "object") {
		return data;
	}
	if ("pages" in data && Array.isArray((data as InfiniteData<unknown>).pages)) {
		return mapInfiniteItems(data as InfiniteData<ItemsPage<T>>, fn);
	}
	if ("items" in data && Array.isArray((data as { items: unknown }).items)) {
		return mapItems(data as { items: T[] }, fn);
	}
	return data;
}

/**
 * Stable React keys for lists that may repeat an id (the same item twice in
 * a pot): `id`, `id#2`, `id#3`… — independent of the array index.
 */
export function keyedByOccurrence<T extends { id: string }>(
	items: T[]
): { item: T; key: string }[] {
	const seen = new Map<string, number>();
	return items.map((item) => {
		const n = (seen.get(item.id) ?? 0) + 1;
		seen.set(item.id, n);
		return { item, key: n === 1 ? item.id : `${item.id}#${n}` };
	});
}

// Tiny in-process TTL cache with in-flight de-duplication for expensive,
// public, read-only aggregates (leaderboards, world map).
import { trackWork } from "../../lib/memory-watch";

interface Entry {
	expires: number;
	/** The value loaded (a stale value is served only once it has). */
	ready: boolean;
	refreshing: boolean;
	/** Until then an expired value is still served while a fresh one loads. */
	staleUntil: number;
	value: Promise<unknown>;
}

/**
 * How long the slow boards (country standings, world map, scoped player and
 * activity boards: 3-9 s on prod, titan#475) serve their last value after it
 * expires while the next one is worked out in the background, so a visitor
 * never waits for the recount.
 */
export const STALE_MS = 60 * 60_000;

/**
 * The same for quick reads that every page asks for (#1459): nobody waits for
 * the reload, and nobody sees a value older than this on top of its own
 * lifetime. Not for a read that leaves out private or banned players (drops,
 * titles, bounties, richest): there a player who hides must be gone at once.
 */
export const BRIEF_STALE_MS = 5 * 60_000;

const entries = new Map<string, Entry>();

/**
 * Upper bound on cached keys. Detail endpoints key by a user-supplied name, so
 * without a cap random names would grow the map without limit.
 */
export const MAX_CACHE_ENTRIES = 2000;

/** How often values nobody can get any more leave the memory. */
export const CACHE_SWEEP_MS = 60_000;
let nextSweep = 0;

function makeRoom(now: number): void {
	const full = entries.size >= MAX_CACHE_ENTRIES;
	// Not only when full: one value can be every owner of an item (#2657).
	if (full || now >= nextSweep) {
		nextSweep = now + CACHE_SWEEP_MS;
		for (const [key, entry] of entries) {
			if (entry.staleUntil <= now) {
				entries.delete(key);
			}
		}
	}
	if (!full) {
		return;
	}
	// Still full: drop the oldest insertions (Map keeps insertion order), plain
	// entries before the slow boards' stale values. Prod's cache is full of
	// per-item and per-player keys, so dropping every expired entry here threw
	// the stale boards away and each first hit after 5 minutes recounted for
	// 4-17 s again (titan#475).
	dropOldest((entry) => entry.staleUntil === entry.expires);
	dropOldest(() => true);
}

function dropOldest(pick: (entry: Entry) => boolean): void {
	for (const [key, entry] of entries) {
		if (entries.size < MAX_CACHE_ENTRIES) {
			return;
		}
		if (pick(entry)) {
			entries.delete(key);
		}
	}
}

/** Number of cached keys (tests). */
export const cacheSize = (): number => entries.size;

const KEY_ID = /[\da-f]{24}|\d{5,}/g;

/** What a key reads, without the player or item it is for. */
const readName = (key: string): string =>
	key.split(":", 3).join(":").replace(KEY_ID, "*");

/** `compute()`, noted for the memory jumps (#5724). */
function load<T>(key: string, compute: () => Promise<T>): Promise<T> {
	const value = compute();
	const done = trackWork("read", () => readName(key));
	value.then(done, done);
	return value;
}

/**
 * `compute()`'s value under `key` for `ttlMs`. With `staleMs`, an expired
 * value is still answered for that long while one background `compute()`
 * replaces it (a failed one keeps the old value and is tried again later).
 */
export function cached<T>(
	key: string,
	ttlMs: number,
	compute: () => Promise<T>,
	staleMs = 0
): Promise<T> {
	const now = Date.now();
	const hit = entries.get(key);
	if (hit && hit.expires > now) {
		return hit.value as Promise<T>;
	}
	if (hit?.ready && hit.staleUntil > now) {
		if (!hit.refreshing) {
			hit.refreshing = true;
			const next = load(key, compute);
			next.then(
				() => {
					if (entries.get(key) === hit) {
						store(key, ttlMs, staleMs, next);
					}
				},
				() => {
					hit.refreshing = false;
				}
			);
		}
		return hit.value as Promise<T>;
	}
	return store(key, ttlMs, staleMs, load(key, compute));
}

function store<T>(
	key: string,
	ttlMs: number,
	staleMs: number,
	value: Promise<T>
): Promise<T> {
	const now = Date.now();
	entries.delete(key);
	makeRoom(now);
	const entry: Entry = {
		expires: now + ttlMs,
		ready: false,
		refreshing: false,
		staleUntil: now + ttlMs + staleMs,
		value,
	};
	entries.set(key, entry);
	value.then(
		() => {
			entry.ready = true;
		},
		// Do not cache failures.
		() => {
			if (entries.get(key) === entry) {
				entries.delete(key);
			}
		}
	);
	return value;
}

export function clearCache(prefix = ""): void {
	for (const key of entries.keys()) {
		if (key.startsWith(prefix)) {
			entries.delete(key);
		}
	}
}

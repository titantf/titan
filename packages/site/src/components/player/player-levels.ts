/**
 * The career level of players whose row came without one, with their
 * Contributor mark and guild tag (player-level.tsx) and the flair they wear
 * (read-flair-avatar.tsx).
 * Every level a page asks for within a moment goes in one request
 * (`GET /api/social/levels?ids=`), and each answer is kept for the next rows:
 * never a request per row, and no timer once the rows are filled.
 */
import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import type { LevelTags } from "@hype/contracts/social";
import { LEVEL_TAGS_MAX } from "@hype/contracts/social-limits";
import { useCallback, useSyncExternalStore } from "react";

import { api } from "@/lib/api-client";

export type LevelTag = LevelTags["levels"][string];

/** Short: the next page a visitor opens must not show an older level (#2581). */
const FRESH_MS = 60_000;
/** After a failed read: no level until a row mounts after this. */
const RETRY_MS = 60_000;
/** Rows of one page mount together; wait this long for the last of them. */
const GATHER_MS = 30;
const STEAM_ID = /^7656\d{13}$/;
/** No account has this id or one below it, or one above the last. */
const BEFORE_FIRST_ID = "76561197960265728";
const LAST_ID = "76561202255233023";

/**
 * The ids the read takes (`steamId64Schema`): one other id in a request and it
 * fails for every player in it. All are 17 digits, so text order is number order.
 */
export const isAccount = (steamId: string) =>
	STEAM_ID.test(steamId) && steamId > BEFORE_FIRST_ID && steamId <= LAST_ID;

interface Entry {
	/** `null`: the player has none. `undefined`: being read for the first time. */
	tag: LevelTag | null | undefined;
	/** No new read before this time. */
	until: number;
}

const entries = new Map<string, Entry>();
const wanted = new Set<string>();
const listeners = new Map<string, Set<() => void>>();

async function readChunk(ids: readonly string[]) {
	let levels: LevelTags["levels"] | undefined;
	try {
		({ levels } = await api.get<LevelTags>(
			`/api/social/levels?ids=${ids.join(",")}`
		));
	} catch {
		// Decoration only: the rows stay without a level, and no message.
	}
	const until = Date.now() + (levels ? FRESH_MS : RETRY_MS);
	for (const id of ids) {
		const tag = levels ? levels[id] : entries.get(id)?.tag;
		entries.set(id, { tag: tag ?? null, until });
		for (const listener of listeners.get(id) ?? []) {
			listener();
		}
	}
}

function readWanted() {
	// Sorted: two visitors of one page ask for the same cached answer.
	const ids = [...wanted].sort();
	wanted.clear();
	for (let at = 0; at < ids.length; at += LEVEL_TAGS_MAX) {
		readChunk(ids.slice(at, at + LEVEL_TAGS_MAX));
	}
}

function want(steamId: string) {
	const entry = entries.get(steamId);
	if (entry && Date.now() < entry.until) {
		return;
	}
	// Held back while the read is on its way, as after a failed one.
	entries.set(steamId, { tag: entry?.tag, until: Date.now() + RETRY_MS });
	if (wanted.size === 0) {
		setTimeout(readWanted, GATHER_MS);
	}
	wanted.add(steamId);
}

const nothing = () => undefined;

/** The level of a SteamID64 so far; see usePlayerLevel for the values. */
export const levelSoFar = (steamId: string) => entries.get(steamId)?.tag;

/** A player just put this on (#1604): shown at once, without a new read. */
export function setReadFlair(steamId: string, flair: FlairLoadout) {
	const entry = entries.get(steamId);
	if (!entry?.tag) {
		return;
	}
	entries.set(steamId, { ...entry, tag: { ...entry.tag, flair } });
	for (const listener of listeners.get(steamId) ?? []) {
		listener();
	}
}

/** Asks for the level of a SteamID64 and tells when it is there. */
export function watchLevel(steamId: string, listener: () => void) {
	if (!isAccount(steamId)) {
		return nothing;
	}
	const own = listeners.get(steamId) ?? new Set();
	listeners.set(steamId, own.add(listener));
	want(steamId);
	return () => {
		own.delete(listener);
		if (own.size === 0 && listeners.get(steamId) === own) {
			listeners.delete(steamId);
		}
	};
}

/**
 * The level of a player; `undefined` while it is read and on the server, null
 * when there is none to show (and without a SteamID64).
 */
export function usePlayerLevel(
	steamId: string | null | undefined
): LevelTag | null | undefined {
	const id = steamId && isAccount(steamId) ? steamId : null;
	const subscribe = useCallback(
		(listener: () => void) => (id ? watchLevel(id, listener) : nothing),
		[id]
	);
	const read = () => (id ? levelSoFar(id) : null);
	return useSyncExternalStore(subscribe, read, () => (id ? undefined : null));
}

// The one Steam module of the TF2 tools: every read of Steam goes through a
// SteamReader. It keeps what Steam answered per SteamID64 (ten minutes as
// fresh, an hour as a fallback for when Steam cannot be asked), shares one
// Steam call between concurrent reads of one player, and takes every call
// from the site's call budget first. Private backpacks and unknown ids are
// kept too, so asking again costs nothing.

import { steamId64Schema } from "@hype/contracts/tf2-shared/ids";

import type { SteamBudget } from "./budget";
import {
	isTransientSteamFailure,
	steamNotConfigured,
	steamRateLimited,
	steamUnavailable,
	unknownPlayer,
} from "./errors";
import { isEquipped, readPlayerItems, type SteamItem } from "./player-items";
import { createSnapshotCache, type Snapshot } from "./snapshot-cache";
import { STEAM_RETRY_MS, type SteamWebApi } from "./web-api";

/** A read younger than this is answered without asking Steam. */
export const STEAM_READ_TTL_MS = 10 * 60_000;
/** A forced refresh still reuses a read younger than this. */
export const MIN_REFRESH_MS = 60_000;
/** The same for a private backpack: its owner opens it and asks right away. */
export const MIN_PRIVATE_REFRESH_MS = 10_000;
/** How long a read is kept as a fallback for when Steam cannot be asked. */
export const STALE_LIMIT_MS = 60 * 60_000;

const MAX_PLAYERS = 5000;
/** Items kept across all players: about 100 MB when every one is a full item. */
const MAX_CACHED_ITEMS = 250_000;
const MAX_VANITY_NAMES = 5000;

const VANITY_FOUND = 1;
const VANITY_NO_MATCH = 42;

/** What of a backpack a read needs: every item, or only the equipped ones. */
export type PlayerItemsScope = "all" | "equipped";

export interface PlayerItemsRead {
	/** When Steam was asked. */
	fetchedAt: Date;
	/** The items read: all of them for scope "all", at least the equipped ones otherwise. */
	items: SteamItem[];
	/** True when the backpack is private: Steam shows nothing. */
	private: boolean;
	/** True when Steam could not be asked just now and this is an older read. */
	stale: boolean;
	/** Items in the backpack as Steam counted them. */
	totalItems: number;
}

export interface ReadPlayerItemsOptions {
	/** Ask Steam again unless the last read is under a minute old (ten seconds
	 * for a private backpack). */
	refresh?: boolean;
	scope?: PlayerItemsScope;
}

export interface SteamReader {
	/** True when a Steam Web API key is set. */
	configured: () => boolean;
	/** The player's backpack. Throws a Tf2SteamError; an unknown id is "unknown_player". */
	playerItems: (
		steamId: string,
		options?: ReadPlayerItemsOptions
	) => Promise<PlayerItemsRead>;
	/** The SteamID64 behind a custom profile name, or null when no profile has it. */
	resolveVanity: (name: string) => Promise<string | null>;
}

export interface SteamReaderOptions {
	api: SteamWebApi;
	budget: SteamBudget;
	maxCachedItems?: number;
	maxPlayers?: number;
	/** Milliseconds since the epoch; Date.now by default. */
	now?: () => number;
}

interface StoredPlayer {
	items: SteamItem[];
	outcome: "ok" | "private" | "unknown";
	scope: PlayerItemsScope;
	totalItems: number;
}

interface Pending {
	promise: Promise<Snapshot<StoredPlayer>>;
	scope: PlayerItemsScope;
}

const covers = (have: PlayerItemsScope, want: PlayerItemsScope): boolean =>
	have === "all" || want === "equipped";

/** How old a kept read may be and still answer. */
function maxAgeOf({ outcome }: StoredPlayer, refresh: boolean): number {
	if (!refresh) {
		return STEAM_READ_TTL_MS;
	}
	return outcome === "private" ? MIN_PRIVATE_REFRESH_MS : MIN_REFRESH_MS;
}

function toRead(
	{ storedAt, value }: Snapshot<StoredPlayer>,
	stale: boolean
): PlayerItemsRead {
	if (value.outcome === "unknown") {
		throw unknownPlayer();
	}
	return {
		fetchedAt: new Date(storedAt),
		items: value.items,
		private: value.outcome === "private",
		stale,
		totalItems: value.totalItems,
	};
}

export function createSteamReader({
	api,
	budget,
	maxCachedItems = MAX_CACHED_ITEMS,
	maxPlayers = MAX_PLAYERS,
	now = Date.now,
}: SteamReaderOptions): SteamReader {
	const players = createSnapshotCache<StoredPlayer>({
		keepMs: STALE_LIMIT_MS,
		maxEntries: maxPlayers,
		maxWeight: maxCachedItems,
		now,
	});
	const vanityNames = createSnapshotCache<string | null>({
		keepMs: STALE_LIMIT_MS,
		maxEntries: MAX_VANITY_NAMES,
		now,
	});
	const pendingPlayers = new Map<string, Pending>();
	const pendingNames = new Map<string, Promise<string | null>>();

	/** Takes one call from the budget; nothing is spent while no key is set. */
	async function spend(): Promise<void> {
		if (!api.configured()) {
			throw steamNotConfigured();
		}
		const wait = await budget.take();
		if (wait) {
			throw steamRateLimited(wait);
		}
	}

	const unreadable = (message: string) =>
		steamUnavailable(message, new Date(now() + STEAM_RETRY_MS));

	async function fetchPlayer(
		steamId: string,
		scope: PlayerItemsScope
	): Promise<Snapshot<StoredPlayer>> {
		await spend();
		const answer = readPlayerItems(await api.playerItems(steamId));
		if (answer.outcome === "unreadable") {
			throw unreadable(
				answer.status === null
					? "Steam sent a backpack answer that could not be read"
					: `Steam could not read the backpack (status ${answer.status})`
			);
		}
		const value: StoredPlayer =
			answer.outcome === "ok"
				? {
						items:
							scope === "all" ? answer.items : answer.items.filter(isEquipped),
						outcome: "ok",
						scope,
						totalItems: answer.totalItems,
					}
				: { items: [], outcome: answer.outcome, scope: "all", totalItems: 0 };
		players.set(steamId, value, value.items.length + 1);
		return { storedAt: now(), value };
	}

	/** One Steam call per player at a time; a read of everything serves both scopes. */
	function sharedFetch(
		steamId: string,
		scope: PlayerItemsScope
	): Promise<Snapshot<StoredPlayer>> {
		const running = pendingPlayers.get(steamId);
		if (running && covers(running.scope, scope)) {
			return running.promise;
		}
		const pending: Pending = {
			promise: fetchPlayer(steamId, scope).finally(() => {
				if (pendingPlayers.get(steamId) === pending) {
					pendingPlayers.delete(steamId);
				}
			}),
			scope,
		};
		pendingPlayers.set(steamId, pending);
		return pending.promise;
	}

	async function playerItems(
		steamId: string,
		{ refresh = false, scope = "all" }: ReadPlayerItemsOptions = {}
	): Promise<PlayerItemsRead> {
		const kept = players.get(steamId);
		const cached = kept && covers(kept.value.scope, scope) ? kept : undefined;
		if (cached && now() - cached.storedAt < maxAgeOf(cached.value, refresh)) {
			return toRead(cached, false);
		}
		try {
			// A player whose whole backpack was kept stays kept whole.
			return toRead(
				await sharedFetch(steamId, kept?.value.scope === "all" ? "all" : scope),
				false
			);
		} catch (error) {
			if (cached && isTransientSteamFailure(error)) {
				return toRead(cached, true);
			}
			throw error;
		}
	}

	async function fetchVanity(name: string): Promise<string | null> {
		await spend();
		const response = (
			(await api.resolveVanity(name)) as {
				response?: { steamid?: unknown; success?: unknown };
			} | null
		)?.response;
		const steamId = response?.steamid;
		let found: string | null;
		if (
			response?.success === VANITY_FOUND &&
			typeof steamId === "string" &&
			steamId64Schema.safeParse(steamId).success
		) {
			found = steamId;
		} else if (response?.success === VANITY_NO_MATCH) {
			found = null;
		} else {
			throw unreadable("Steam could not look up the profile name");
		}
		vanityNames.set(name, found);
		return found;
	}

	async function resolveVanity(rawName: string): Promise<string | null> {
		// Profile names are not case sensitive on Steam.
		const name = rawName.toLowerCase();
		const cached = vanityNames.get(name);
		if (cached && now() - cached.storedAt < STEAM_READ_TTL_MS) {
			return cached.value;
		}
		let pending = pendingNames.get(name);
		if (!pending) {
			pending = fetchVanity(name).finally(() => pendingNames.delete(name));
			pendingNames.set(name, pending);
		}
		try {
			return await pending;
		} catch (error) {
			if (cached && isTransientSteamFailure(error)) {
				return cached.value;
			}
			throw error;
		}
	}

	return { configured: api.configured, playerItems, resolveVanity };
}

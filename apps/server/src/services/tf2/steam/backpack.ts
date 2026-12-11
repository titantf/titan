// A player's TF2 backpack in the trading board's item model, read from
// Steam's IEconItems_440/GetPlayerItems through the one Steam module
// (./reader.ts: cache per SteamID, call budget, timeouts).
//
//   readTf2Backpack(steamId64) -> Inventory (@hype/contracts/tf2-trading/items)
//
// It throws a Tf2SteamError (./errors.ts) whose `failure` says why:
//   "private"         the backpack is private (409 INVENTORY_PRIVATE)
//   "unknown_player"  no Steam account has this id (404 NOT_FOUND)
//   "rate_limited"    Steam or the site's call budget says wait; error.retryAt
//                     (503 STEAM_RATE_LIMITED)
//   "unavailable"     Steam is down or unreadable; error.retryAt
//                     (502 STEAM_UNAVAILABLE)
//   "not_configured"  no Steam Web API key, or no item catalog registered
//                     (503 STEAM_NOT_CONFIGURED)
// A read that fails for a passing reason answers the last read of the same
// player when it is under an hour old, marked `stale: true`.

import { steamId64Schema } from "@hype/contracts/tf2-shared/ids";
import type { Inventory, OwnedItem } from "@hype/contracts/tf2-trading/items";
import type { Tf2ItemCatalog } from "./catalog-port";
import { getTf2ItemCatalog } from "./catalog-port";
import { defaultSteamReader } from "./default-reader";
import { backpackPrivate, steamNotConfigured, unknownPlayer } from "./errors";
import { mapPlayerItem } from "./map-items";
import type { SteamReader } from "./reader";

export interface ReadBackpackOptions {
	/** Names, icons and classes by defindex; the registered catalog by default. */
	catalog?: Tf2ItemCatalog;
	/** Ask Steam again unless the last read is under a minute old. */
	refresh?: boolean;
	/** The Steam module to read through; the server's own by default. */
	steam?: SteamReader;
}

/**
 * The player's whole TF2 backpack. `items` holds every item the catalog can
 * name; `totalAssets` counts all of them, also those it cannot.
 */
export async function readTf2Backpack(
	steamId64: string,
	{ catalog, refresh = false, steam }: ReadBackpackOptions = {}
): Promise<Inventory> {
	if (!steamId64Schema.safeParse(steamId64).success) {
		throw unknownPlayer("Not the SteamID64 of a Steam account");
	}
	const names = catalog ?? getTf2ItemCatalog();
	if (!names) {
		throw steamNotConfigured("The TF2 item catalog is not loaded");
	}
	const read = await (steam ?? defaultSteamReader()).playerItems(steamId64, {
		refresh,
		scope: "all",
	});
	if (read.private) {
		throw backpackPrivate();
	}
	const items: OwnedItem[] = [];
	for (const raw of read.items) {
		const item = mapPlayerItem(raw, names);
		if (item) {
			items.push(item);
		}
	}
	return {
		fetchedAt: read.fetchedAt.toISOString(),
		items,
		stale: read.stale,
		steamId: steamId64,
		totalAssets: read.totalItems,
	};
}

/**
 * The player's items with these asset ids, in the order asked. An id that is
 * not in the backpack is absent from the answer.
 */
export async function readTf2BackpackItems(
	steamId64: string,
	assetIds: readonly string[],
	options: ReadBackpackOptions = {}
): Promise<OwnedItem[]> {
	const { items } = await readTf2Backpack(steamId64, options);
	const byAsset = new Map(items.map((item) => [item.assetId, item]));
	return assetIds.flatMap((assetId) => byAsset.get(assetId) ?? []);
}

// What the trading services need from outside: the item catalog, a reader of
// Steam backpacks and a clock. The running server builds them in
// live-deps.ts; tests pass their own.

import type { Inventory, OwnedItem } from "@hype/contracts/tf2-trading/items";

import type { CatalogProvider } from "./catalog/catalog";

export interface TradingDeps {
	/**
	 * The items of a trader's TF2 backpack. Only ever called with the Steam id
	 * of the signed-in poster or of a post's stored owner, never one a client
	 * sent. Steam itself is read by services/tf2/steam alone.
	 */
	backpack: (steamId: string) => Promise<readonly OwnedItem[]>;
	catalog: CatalogProvider;
	/**
	 * The signed-in trader's whole backpack with when it was read, for the
	 * post screen's backpack picker. Only ever called with the session's own
	 * Steam id. `refresh` asks Steam again unless the last read is under a
	 * minute old.
	 */
	inventory: (steamId: string, refresh: boolean) => Promise<Inventory>;
	now: () => Date;
}

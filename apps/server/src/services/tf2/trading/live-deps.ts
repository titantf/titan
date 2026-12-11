// The trading board's dependencies on the running server: the item catalog
// read from the TF2 asset files (services/tf2/catalog), backpacks read by the
// one Steam module (services/tf2/steam) and the wall clock. Built on first
// use; tests put their own in place with setTradingDeps.

import { tf2JsonSource } from "../catalog/source";
import { readTf2Backpack } from "../steam/backpack";
import { catalogFrom } from "./catalog/catalog";
import type { TradingDeps } from "./deps";

let deps: TradingDeps | null = null;

function build(): TradingDeps {
	const catalog = catalogFrom(tf2JsonSource());
	return {
		// Named by the same catalog the board validates wants against.
		backpack: async (steamId) =>
			(await readTf2Backpack(steamId, { catalog: await catalog() })).items,
		catalog,
		inventory: async (steamId, refresh) =>
			readTf2Backpack(steamId, { catalog: await catalog(), refresh }),
		now: () => new Date(),
	};
}

/** The server's trading dependencies. */
export function tradingDeps(): TradingDeps {
	deps ??= build();
	return deps;
}

/** TEST ONLY: the board runs on `next` (null builds the real ones again). */
export function setTradingDeps(next: TradingDeps | null): void {
	deps = next;
}

/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { SLOT_IDS } from "@/components/tf2/loadout-kit";
import { loadoutHref } from "@/components/tf2/loadouts/loadout-payload";
import { INVENTORY_PAGES } from "@/config/inventory-pages";
import { LOADOUT_PAGES } from "@/config/loadout-pages";

import { cleanAddress } from "../clean-addresses";

describe("old addresses of the Loadout and the inventory", () => {
	test.each([
		["/loadout?tab=site", "/loadout/website"],
		["/loadout?tab=cosmetics", "/shop?category=Site+Look"],
		["/loadout/cosmetics", "/shop?category=Site+Look"],
		["/wardrobe", "/shop?category=Site+Look"],
		// The Builder is part of the Loadout itself (#2031).
		["/loadout?tab=tf2", "/loadout"],
		["/loadout?tab=tf2&view=browse", "/loadout?loadouts=browse"],
		["/loadout?tab=tf2&view=mine", "/loadout?loadouts=mine"],
		["/loadout?tab=tf2&l=abc123", "/loadout/shared/abc123"],
		[
			"/loadout?tab=tf2&c=soldier&primary=18-k3-w2&team=blu",
			"/loadout/shared?c=soldier&primary=18-k3-w2&team=blu",
		],
		[
			"/loadout?tab=tf2&view=browse&cls=spy&sort=saves",
			"/loadout?c=spy&loadouts=browse",
		],
		["/loadout/builder", "/loadout"],
		["/loadout/builder?c=spy&name=2024", "/loadout?c=spy&name=2024"],
		["/loadout/builder?c=spy&bare=1", "/loadout/shared?c=spy&bare=1"],
		["/loadout/builder?l=abc123", "/loadout/shared/abc123"],
		// A saved loadout with changes on top names both.
		[
			"/loadout/builder?l=abc123&c=soldier&primary=18",
			"/loadout/shared/abc123?c=soldier&primary=18",
		],
		["/loadout/builder/mine", "/loadout?loadouts=mine"],
		["/loadout/builder/browse", "/loadout?loadouts=browse"],
		[
			"/loadout/builder/browse?cls=spy&sort=saves",
			"/loadout?c=spy&loadouts=browse",
		],
		["/loadout/tf2", "/loadout"],
		["/loadout/tf2?l=abc123", "/loadout/shared/abc123"],
		["/loadout/tf2/mine", "/loadout?loadouts=mine"],
		["/loadout/tf2/browse", "/loadout?loadouts=browse"],
		["/loadout?tab=site&avatar=choose", "/loadout/website?avatar=choose"],
		// A part or a view it never had opens what it opened before.
		["/loadout?tab=hats", "/loadout"],
		["/loadout?tab=toString", "/loadout"],
		["/loadout?tab=tf2&view=hats", "/loadout"],
		["/inventory?mode=sell", "/inventory/quicksell"],
		["/inventory?mode=delete", "/inventory/quick-delete"],
		["/inventory?mode=favourite", "/inventory/quick-favourite"],
		["/inventory?mode=group", "/inventory/speed-favourite"],
		[
			"/inventory?category=Trail&mode=sell&q=hat",
			"/inventory/quicksell?category=Trail&q=hat",
		],
		["/inventory?mode=inspect", "/inventory"],
	])("%s leads to %s", (from, to) => {
		const [path = "", search = ""] = from.split("?");
		expect(cleanAddress(path, `?${search}`)).toBe(to);
	});

	test("an address without a part stays", () => {
		expect(cleanAddress("/loadout", "")).toBeNull();
		expect(cleanAddress("/loadout", "?preset=b")).toBeNull();
		expect(cleanAddress("/inventory", "?category=Chest&q=hat")).toBeNull();
	});

	test("a Builder link opens its item, whichever slot it is in", () => {
		for (const slot of SLOT_IDS) {
			const href = loadoutHref({
				cls: "spy",
				effect: "",
				held: "melee",
				kit: { [slot]: { defindex: 30 } },
				name: "",
			});
			const [, search] = href.split("?");
			expect(cleanAddress("/loadout/builder", `?${search}`)).toBe(href);
		}
	});

	test("a new address is never an old one: one step is enough", () => {
		for (const { path } of Object.values(LOADOUT_PAGES)) {
			expect(cleanAddress(path, "?l=abc123&cls=spy")).toBeNull();
			expect(cleanAddress(path, "?c=spy&loadouts=browse")).toBeNull();
		}
		for (const path of ["/loadout/shared", "/loadout/shared/abc123"]) {
			expect(cleanAddress(path, "?c=soldier&primary=18")).toBeNull();
		}
		for (const { path } of Object.values(INVENTORY_PAGES)) {
			expect(cleanAddress(path, "?category=Chest")).toBeNull();
		}
	});
});

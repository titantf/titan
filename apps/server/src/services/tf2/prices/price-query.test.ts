// Which price an item gets, and the names it is looked up by (#1375).
import { describe, expect, test } from "bun:test";

import type { ItemSpec } from "@hype/contracts/tf2-trading/item-spec";
import type {
	CatalogItem,
	CatalogKind,
} from "@hype/contracts/tf2-trading/items";

import {
	listingNames,
	type PriceCatalog,
	pricedSpec,
	priceTarget,
} from "./price-query";

const item = (
	defindex: number,
	name: string,
	kind: CatalogKind
): CatalogItem => ({
	classes: [],
	defindex,
	iconUrl: "",
	kind,
	name,
	slot: null,
});

const ITEMS = [
	item(205, "Rocket Launcher", "weapon"),
	item(378, "The Team Captain", "cosmetic"),
	item(5022, "Mann Co. Supply Crate", "crate"),
];

const catalog: PriceCatalog = {
	effectName: (id) => (id === 13 ? "Burning Flames" : undefined),
	item: (defindex) => ITEMS.find((known) => known.defindex === defindex),
	skins: () => undefined,
};

const names = (spec: ItemSpec) => listingNames(catalog, spec);

describe("the item a price is for", () => {
	test("paint and a craft number are priced as the plain copy", () => {
		const plain = priceTarget(catalog, { defindex: 378, quality: "unique" });
		expect(
			priceTarget(catalog, {
				craftNumber: 7,
				craftable: true,
				defindex: 378,
				elevatedStrange: false,
				killstreak: 0,
				paint: 1_315_860,
				quality: "unique",
			})
		).toEqual(plain);
	});

	test("any quality means the plain copy, which already meets it", () => {
		expect(pricedSpec({ defindex: 205 }, "weapon")?.quality).toBe("unique");
		const skinned = { defindex: 205, effect: 701, skin: 4, wear: 1 } as const;
		expect(pricedSpec(skinned, "weapon")?.quality).toBe("decorated");
	});

	test("an item without one single price has none", () => {
		expect(
			pricedSpec({ defindex: 378, quality: "unusual" }, "cosmetic")
		).toBeNull();
		expect(
			pricedSpec({ defindex: 200, quality: "decorated", skin: 4 }, "weapon")
		).toBeNull();
		expect(priceTarget(catalog, { defindex: 5022 })).toBeNull();
		expect(priceTarget(catalog, { defindex: 1 })).toBeNull();
	});
});

describe("the names on backpack.tf", () => {
	test("say the quality and the look, never The", () => {
		expect(names({ defindex: 378, quality: "unique" })).toEqual([
			"Team Captain",
		]);
		expect(
			names({
				australium: true,
				defindex: 205,
				killstreak: 3,
				quality: "strange",
			})
		).toEqual(["Strange Professional Killstreak Australium Rocket Launcher"]);
	});

	test("say when it cannot be crafted with", () => {
		expect(
			names({ craftable: false, defindex: 378, quality: "unique" })
		).toEqual(["Non-Craftable Team Captain"]);
	});

	test("try an Unusual by its effect, then by its general name", () => {
		expect(names({ defindex: 378, effect: 13, quality: "unusual" })).toEqual([
			"Burning Flames Team Captain",
			"Unusual Team Captain",
		]);
	});
});

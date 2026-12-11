// Supply fragment consumable pick: a roll for a rarity with no consumables in
// the drop pool steps down to the next lower rarity that has one.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_store?replicaSet=rs0 \
//      bun test src/services/game/store/fragment-pick
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import { StoreItemModel } from "@hype/db";

import { clearGameDb, setupGameTests } from "../testing/setup";
import { clearCatalogCache } from "./catalog";
import { pickConsumableAtOrBelow } from "./grants";

setDefaultTimeout(30_000);

beforeAll(async () => {
	await setupGameTests();
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	clearCatalogCache();
});

let nextId = 7000;
const seed = (items: { function?: string; quality: string; type?: string }[]) =>
	StoreItemModel.insertMany(
		items.map((i) => {
			nextId += 1;
			return {
				function: i.function ?? "Item_Nuke",
				legacyId: nextId,
				name: `${i.quality} ${nextId}`,
				price: 100,
				quality: i.quality,
				sale: 0,
				type: i.type ?? "Consumable",
			};
		})
	);

describe("pickConsumableAtOrBelow", () => {
	test("returns an item of the rolled rarity when the pool has one", async () => {
		await seed([{ quality: "Exotic" }, { quality: "Mythic" }]);
		expect((await pickConsumableAtOrBelow("Exotic"))?.quality).toBe("Exotic");
	});

	test("steps down past empty rarities to the next one with items", async () => {
		await seed([{ quality: "Mythic" }, { quality: "Common" }]);
		expect((await pickConsumableAtOrBelow("Lost"))?.quality).toBe("Mythic");
		expect((await pickConsumableAtOrBelow("Sacred"))?.quality).toBe("Mythic");
	});

	test("never steps up, and gives nothing when the pool is empty below", async () => {
		await seed([{ quality: "Epic" }]);
		expect(await pickConsumableAtOrBelow("Rare")).toBeNull();
		expect(await pickConsumableAtOrBelow("Common")).toBeNull();
	});

	test("skips items the drop pool excludes", async () => {
		await seed([
			{ function: "Item_Gift25", quality: "Exotic" },
			{ quality: "Exotic", type: "Trail" },
			{ quality: "Legendary" },
		]);
		expect((await pickConsumableAtOrBelow("Exotic"))?.quality).toBe(
			"Legendary"
		);
	});
});

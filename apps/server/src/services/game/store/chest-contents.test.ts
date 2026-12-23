// GET /catalog/chests/:itemRef/contents (#125): the in-game list is the pool
// the opening draws from, with each item's own chance, in pages.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import { UNUSUAL_TITLE_CHANCE_PCT } from "@hype/contracts/unusual-effects";
import { ChestContentsPage } from "@hype/game-contract";

import type { App } from "../../../app";
import { chestContents } from "../../inventory/chest-contents";
import { setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import { resetStore, STORE_MODELS, seedItems } from "./test-kit";

const CHEST_REF = 7001;
const NOT_A_CHEST_REF = 7006;

let app: App;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests([...STORE_MODELS]);
}, 120_000);

beforeEach(resetStore);

/** A Rare chest with two other Rare items and one Epic item to win. */
const seedChest = () =>
	seedItems([
		{
			function: "Chest",
			legacyId: CHEST_REF,
			name: "Rare Chest",
			price: 300,
			quality: "Rare",
		},
		{ legacyId: 7002, name: "Rare A", price: 100, quality: "Rare" },
		{ legacyId: 7003, name: "Rare B", price: 100, quality: "Rare" },
		{ legacyId: 7004, name: "Epic A", price: 100, quality: "Epic" },
		// Not in the pool: free, and of another rarity.
		{ legacyId: 7005, name: "Free Rare", price: 0, quality: "Rare" },
		{ legacyId: NOT_A_CHEST_REF, name: "Common A", price: 100 },
	]);

describe("GET /catalog/chests/:itemRef/contents", () => {
	test("lists the pools of the opening with each item's chance", async () => {
		const ids = await seedChest();
		const sim = await createSimServer(app);
		const res = await sim.request(
			"GET",
			`/catalog/chests/${CHEST_REF}/contents`
		);
		expect(res.status).toBe(200);
		const page = ChestContentsPage.parse(await res.json());

		const { pools } = await chestContents(String(ids.get(CHEST_REF)));
		expect(page.items.map((i) => i.n)).toEqual(
			pools.flatMap((p) => p.items.map((i) => i.name))
		);
		// The chest is a priced Rare item, so it is in its own pool: 97% over
		// three Rare items, and the 3% upgrade is the one Epic item.
		expect(page.items).toEqual([
			{ c: "32%", n: "Rare A", q: "Rare" },
			{ c: "32%", n: "Rare B", q: "Rare" },
			{ c: "32%", n: "Rare Chest", q: "Rare" },
			{ c: "3%", n: "Epic A", q: "Epic" },
		]);
		expect(page).toMatchObject({ listed: 4, page: 0, pages: 1, total: 4 });

		// The item's `_id` works like its legacy id.
		const byId = await sim.request(
			"GET",
			`/catalog/chests/${ids.get(CHEST_REF)}/contents`
		);
		expect(await byId.json()).toEqual(page);
	});

	test("a chest that can give a title shows the Unusual chance", async () => {
		await seedChest();
		await seedItems([
			{
				legacyId: 7007,
				name: "Player Title: Rare",
				price: 100,
				quality: "Rare",
				type: "Player Title",
			},
		]);
		const sim = await createSimServer(app);
		const res = await sim.request(
			"GET",
			`/catalog/chests/${CHEST_REF}/contents`
		);
		const page = ChestContentsPage.parse(await res.json());
		expect(page.unusual).toBe(`${UNUSUAL_TITLE_CHANCE_PCT}%`);
	});

	test("pages the list", async () => {
		await seedChest();
		const sim = await createSimServer(app);
		const res = await sim.request(
			"GET",
			`/catalog/chests/${CHEST_REF}/contents?limit=3&page=1`
		);
		const page = ChestContentsPage.parse(await res.json());
		expect(page.items.map((i) => i.n)).toEqual(["Epic A"]);
		expect(page).toMatchObject({ listed: 4, page: 1, pages: 2, total: 4 });
	});

	test("refuses an unknown item and an item that is no chest", async () => {
		await seedChest();
		const sim = await createSimServer(app);
		const unknown = await sim.request("GET", "/catalog/chests/7999/contents");
		expect(unknown.status).toBe(404);
		expect(await unknown.json()).toMatchObject({
			error: { code: "ITEM_NOT_FOUND" },
		});
		const other = await sim.request(
			"GET",
			`/catalog/chests/${NOT_A_CHEST_REF}/contents`
		);
		expect(other.status).toBe(400);
		expect(await other.json()).toMatchObject({
			error: { code: "NOT_A_CHEST" },
		});
	});
});

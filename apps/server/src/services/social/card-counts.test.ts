// The card counts behind the card collector level (#4616): the same as the card
// page's, in two reads, and the hero's tiles show them without a second read of
// the profile. The levels themselves: ./player-levels.test.ts.
import { afterAll, beforeAll, beforeEach, expect, spyOn, test } from "bun:test";
import {
	CollectionSlotModel,
	InventoryItemModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { listCardSeries } from "../inventory/card-list";
import { invalidateStoreCatalog } from "../inventory/catalog-cache";
import { grantItems } from "../inventory/testing";
import { cardSeriesCounts } from "./card-counts";

let seq = 0;

async function makePlayer(extra: Record<string, unknown> = {}) {
	seq += 1;
	const userId = new mongoose.Types.ObjectId();
	const steamId = String(76_561_198_300_000_000n + BigInt(seq));
	await ProfileModel.create({ name: `C${seq}`, steamId, userId, ...extra });
	return { steamId, userId };
}

function item(fields: Record<string, unknown>) {
	seq += 1;
	return StoreItemModel.create({ name: `Item ${seq}`, ...fields });
}

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
	await Promise.all([ProfileModel, CollectionSlotModel].map((m) => m.init()));
}, 60_000);

beforeEach(async () => {
	await Promise.all(
		[ProfileModel, StoreItemModel, CollectionSlotModel, InventoryItemModel].map(
			(m) => m.collection.deleteMany({})
		)
	);
	invalidateStoreCatalog();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

test("the counts equal the card page's, with two reads for all series", async () => {
	// Cards of three series, one of them in two ranges, and no card at all.
	const [nine, second, map, early, late] = await Promise.all(
		[3201, 3202, 3801, 3873, 3989].map((legacyId) =>
			item({ legacyId, type: "Trading Card" })
		)
	);
	await item({ legacyId: 3901, type: "Trading Card" });
	if (!(nine && second && map && early && late)) {
		throw new Error("no cards");
	}
	const p = await makePlayer();
	for (const [card, copies] of [
		[nine, 3],
		[map, 1],
		[early, 1],
		[late, 2],
	] as const) {
		// biome-ignore lint/performance/noAwaitInLoops: deterministic setup
		await grantItems(p, card._id, copies);
	}
	// A wrapped card counts on neither (#2425).
	await InventoryItemModel.updateMany(
		{ itemId: map._id, userId: p.userId },
		{ $set: { wrap: { at: new Date(), by: p.userId } } }
	);
	const page = await listCardSeries(p.userId);

	const finds = spyOn(StoreItemModel, "find");
	const counts = spyOn(InventoryItemModel, "aggregate");
	try {
		const light = await cardSeriesCounts(p.userId);
		expect(light).toEqual(page.map(({ owned, total }) => ({ owned, total })));
		expect(light.map((s) => `${s.owned}/${s.total}`)).toEqual([
			"1/2",
			"0/1",
			"0/0",
			"2/2",
			"0/0",
			"0/0",
		]);
		expect(finds).toHaveBeenCalledTimes(1);
		expect(counts).toHaveBeenCalledTimes(1);
	} finally {
		finds.mockRestore();
		counts.mockRestore();
	}
});

test("the hero's tiles read the profile once, and show the same levels", async () => {
	// Imported after this file's own connection: these open the app's when
	// there is none.
	const { featuredStatsFor } = await import("./featured-stats");
	const { playerLevelsFor } = await import("./player-levels");
	const trails = await Promise.all(
		[1, 2].map(() => item({ price: 5, type: "Trail" }))
	);
	const card = await item({ legacyId: 3201, type: "Trading Card" });
	await item({ legacyId: 3202, type: "Trading Card" });
	invalidateStoreCatalog();
	const p = await makePlayer({
		settings: { featuredStats: ["itemCollector", "cardCollector"] },
	});
	await CollectionSlotModel.insertMany(
		trails.map(({ _id: itemId }) => ({ itemId, ...p }))
	);
	await grantItems(p, card._id, 1);

	const reads = spyOn(ProfileModel, "findOne");
	let hero: Awaited<ReturnType<typeof featuredStatsFor>>;
	try {
		hero = await featuredStatsFor(p.steamId, null);
		expect(reads).toHaveBeenCalledTimes(1);
	} finally {
		reads.mockRestore();
	}
	const { body } = await playerLevelsFor(p.steamId, null);
	// Two trails, one finished section: 2 + 25 = 27 points, level 3.
	expect(body.items?.level).toBe(3);
	expect(body.cards?.level).toBe(1);
	expect(hero.body.tiles.map(({ key, value }) => ({ key, value }))).toEqual([
		{ key: "itemCollector", value: 3 },
		{ key: "cardCollector", value: 1 },
	]);
});

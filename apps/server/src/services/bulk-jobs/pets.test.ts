// Feeding and selling several pets (#4585) as bulk jobs on a real database:
// one meal and one listing per pet, whatever happens to the worker, and what a
// single feeding or listing refuses is skipped with the reason.
import {
	afterAll,
	beforeAll,
	beforeEach,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { PET_FOOD_ITEM_TYPE, PET_SLOT_ID } from "@hype/contracts/pets";
import { PET_FOODS, petFoodFunction } from "@hype/contracts/pets/care";
import { loadoutLayer } from "@hype/contracts/preset-ids";
import {
	InventoryItemModel,
	MarketListingModel,
	mongoose,
	StoreItemModel,
} from "@hype/db";

import { player } from "../../testing/contracts-hub-fixtures";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
await import("../game");
const { expireClaim, jobRow, makeItem, mustClaim, pressKey, workOneGroup } =
	await import("../../testing/bulk-job-fixtures");
const { equipItem } = await import("../inventory/loadout");
const { givePet } = await import("../inventory/pets/testing");
const { grantItems } = await import("../inventory/testing");
const { workJob } = await import("./engine");
const { startFeedPetsJob, startSellPetsJob } = await import("./start");
const { runBulkJobs } = await import("./worker");

setDefaultTimeout(60_000);

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	await resetTestDatabase();
});

beforeEach(async () => {
	await clearTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

type Owner = Awaited<ReturnType<typeof keeper>>;

const keeper = async () => ({ ...(await player()), name: "Keeper" });

/** `foods` tells how full each pet is; their ids. */
async function pets(owner: Owner, foods: readonly number[]) {
	const ids: string[] = [];
	for (const food of foods) {
		// biome-ignore lint/performance/noAwaitInLoops: each pet takes the next serial
		ids.push((await givePet(owner, { food })).id);
	}
	return ids;
}

/** `count` loaves: 20 points of food each. */
async function bread(owner: Owner, count: number) {
	const item = await makeItem({
		function: petFoodFunction("bread"),
		name: PET_FOODS.bread.name,
		type: PET_FOOD_ITEM_TYPE,
	});
	await grantItems(owner, item._id, count);
	return item._id;
}

const foodOf = async (ids: readonly string[]) => {
	const rows = await InventoryItemModel.find({ _id: { $in: ids } }).lean();
	const byId = new Map(rows.map((row) => [String(row._id), row.pet?.food]));
	return ids.map((id) => byId.get(id));
};

const listed = async ({ userId }: Owner) =>
	(await MarketListingModel.find({ sellerId: userId, status: "active" }).lean())
		.map(({ price }) => price)
		.toSorted((a, b) => a - b);

/** Pets that may be sold for up to a few credits. */
async function dearPets(owner: Owner, count: number) {
	const ids = await pets(
		owner,
		Array.from({ length: count }, () => 80)
	);
	await StoreItemModel.updateMany({}, { $set: { price: 1000 } });
	return ids;
}

test("each pet gets one meal; a full one and one without food are skipped", async () => {
	const owner = await keeper();
	const ids = await pets(owner, [10, 100, 20, 30]);
	const loaf = await bread(owner, 2);
	const { job, started } = await startFeedPetsJob(owner, {
		ids: [...ids, ...ids],
		key: pressKey(),
	});
	expect(started).toBe(true);
	expect(job).toMatchObject({ kind: "feed", total: 4 });
	await runBulkJobs();
	const row = await jobRow(job.id);
	expect(row).toMatchObject({ done: 2, status: "done" });
	expect(row.failed.map(({ code, count }) => [code, count])).toEqual([
		["PET_FULL", 1],
		["NO_FOOD", 1],
	]);
	expect(await foodOf(ids)).toEqual([30, 100, 40, 30]);
	expect(await InventoryItemModel.countDocuments({ itemId: loaf })).toBe(0);
});

test("the same press, and two workers, feed each pet once", async () => {
	const owner = await keeper();
	const ids = await pets(owner, [0, 0, 0, 0]);
	const loaf = await bread(owner, 10);
	const press = { ids, key: pressKey() };
	const { job } = await startFeedPetsJob(owner, press);
	expect((await startFeedPetsJob(owner, press)).job.id).toBe(job.id);
	await workOneGroup();
	const dead = await mustClaim();
	await expireClaim(job.id);
	await Promise.all([workJob(dead), runBulkJobs()]);
	await runBulkJobs();
	expect((await startFeedPetsJob(owner, press)).job.id).toBe(job.id);
	await runBulkJobs();
	expect(await jobRow(job.id)).toMatchObject({ done: 4, status: "done" });
	expect(await foodOf(ids)).toEqual([20, 20, 20, 20]);
	expect(await InventoryItemModel.countDocuments({ itemId: loaf })).toBe(6);
});

test("never a pet of another player", async () => {
	const [owner, other] = [await keeper(), await keeper()];
	const ids = await pets(other, [10]);
	await bread(owner, 1);
	const feed = await startFeedPetsJob(owner, { ids, key: pressKey() });
	await runBulkJobs();
	const sell = await startSellPetsJob(owner, {
		items: ids.map((id) => ({ id, priceCents: 500 })),
		key: pressKey(),
	});
	await runBulkJobs();
	expect(await jobRow(feed.job.id)).toMatchObject({ done: 0, status: "done" });
	expect(await jobRow(sell.job.id)).toMatchObject({ done: 0, status: "done" });
	expect(await foodOf(ids)).toEqual([10]);
	expect(await MarketListingModel.countDocuments()).toBe(0);
});

test("each pet is listed for its price; a favourite and the worn one stay", async () => {
	const owner = await keeper();
	const ids = await dearPets(owner, 4);
	const [first = "", second = "", loved = "", worn = ""] = ids;
	await InventoryItemModel.updateOne(
		{ _id: loved },
		{ $set: { favourite: true } }
	);
	await equipItem(owner, worn, 0, PET_SLOT_ID);
	const { job } = await startSellPetsJob(owner, {
		items: [
			{ id: first, priceCents: 300 },
			{ id: second, priceCents: 400 },
			{ id: loved, priceCents: 500 },
			{ id: worn, priceCents: 600 },
		],
		key: pressKey(),
	});
	await runBulkJobs();
	const row = await jobRow(job.id);
	expect(row).toMatchObject({ done: 2, status: "done", total: 4 });
	expect(row.failed.map(({ code }) => code)).toContain("PET_WORN");
	expect(row.failed).toHaveLength(2);
	expect(await listed(owner)).toEqual([300, 400]);
	expect(
		await InventoryItemModel.countDocuments({ _id: { $in: [loved, worn] } })
	).toBe(2);
});

test("a pet of one class, or of another loadout, stays too (#5937)", async () => {
	const owner = await keeper();
	const ids = await dearPets(owner, 3);
	const [free = "", medic = "", other = ""] = ids;
	await equipItem(owner, medic, loadoutLayer(0, 5), PET_SLOT_ID);
	await equipItem(owner, other, 1, PET_SLOT_ID);
	const { job } = await startSellPetsJob(owner, {
		items: ids.map((id) => ({ id, priceCents: 300 })),
		key: pressKey(),
	});
	await runBulkJobs();
	const row = await jobRow(job.id);
	expect(row).toMatchObject({ done: 1, status: "done", total: 3 });
	expect(new Set(row.failed.map(({ code }) => code))).toEqual(
		new Set(["PET_WORN"])
	);
	expect(await InventoryItemModel.exists({ _id: free })).toBeNull();
	expect(
		await InventoryItemModel.countDocuments({ _id: { $in: [medic, other] } })
	).toBe(2);
});

test("two workers list each pet once", async () => {
	const owner = await keeper();
	const ids = await dearPets(owner, 3);
	const { job } = await startSellPetsJob(owner, {
		items: ids.map((id) => ({ id, priceCents: 300 })),
		key: pressKey(),
	});
	await workOneGroup();
	const dead = await mustClaim();
	await expireClaim(job.id);
	await Promise.all([workJob(dead), runBulkJobs()]);
	await runBulkJobs();
	expect(await jobRow(job.id)).toMatchObject({ done: 3, status: "done" });
	expect(await listed(owner)).toEqual([300, 300, 300]);
});

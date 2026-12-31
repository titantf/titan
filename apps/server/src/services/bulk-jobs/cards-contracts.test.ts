// Bulk auto craft and Claim all on a real database: the cards and runs are
// used once, what they gave is in the drops list and in the job's detail.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { crateSize } from "@hype/contracts/card-crate";
import {
	InventoryItemModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";

import {
	player,
	runOf,
	seedContract,
} from "../../testing/contracts-hub-fixtures";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
// The reward handlers, as in the running server.
await import("../game");
const { dropsOf, jobRow, makeItem, ownedOf, pressKey } = await import(
	"../../testing/bulk-job-fixtures"
);
const { listCardSeries } = await import("../inventory/card-list");
const { craftSet } = await import("../inventory/chests");
const { craftBatch } = await import("../inventory/craft-batch");
const { grantItems } = await import("../inventory/testing");
const { startCardsJob, startContractsJob } = await import("./start");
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

/** The nine cards of series 1 and something in every supply crate roll. */
async function seedCards() {
	const cards = await Promise.all(
		Array.from({ length: 9 }, (_, i) =>
			makeItem({ legacyId: 3201 + i, type: "Trading Card" })
		)
	);
	await Promise.all(
		["Uncommon", "Rare", "Epic", "Legendary"].map((quality) =>
			makeItem({ price: 100, quality })
		)
	);
	return cards.map(({ _id }) => _id);
}

describe("cards", () => {
	test("crafts every set the cards make, over several groups", async () => {
		const owner = await player();
		const cards = await seedCards();
		await Promise.all(cards.map((card) => grantItems(owner, card, 7)));
		// One more of one card makes no set.
		await grantItems(owner, String(cards[0]));
		const { job, started } = await startCardsJob(owner, {
			key: pressKey(),
			series: 1,
		});
		expect(started).toBe(true);
		expect(job).toMatchObject({ kind: "cards", reel: false, total: 7 });
		await runBulkJobs();
		const row = await jobRow(job.id);
		expect(row).toMatchObject({ done: 7, play: null, status: "done" });
		const used = row.detail?.kind === "cards" ? row.detail.used : [];
		expect(used.map(({ quantity }) => quantity)).toEqual(cards.map(() => 7));
		expect(await ownedOf(owner.userId, cards)).toBe(1);
		const drops = await dropsOf(job.id);
		expect(drops.copies).toBeGreaterThan(0);
		expect(await ownedOf(owner.userId, drops.itemIds)).toBe(drops.copies);
		// Only the first crate is an ordinary one, over all groups (#2038).
		const repeat = await InventoryItemModel.countDocuments({
			noResale: true,
			userId: owner.userId,
		});
		expect(repeat).toBeGreaterThanOrEqual(6 * 10);
		expect(drops.copies - repeat).toBeGreaterThanOrEqual(10);
		// At most 6, 4, 2 and 1 of a roll's item: one crate, not two.
		expect(drops.copies - repeat).toBeLessThanOrEqual(37);
	});

	test("every unit of an old stack of cards makes a set", async () => {
		const owner = await player();
		const cards = await seedCards();
		await InventoryItemModel.insertMany(
			cards.map((itemId) => ({
				itemId,
				quantity: 3,
				steamId: owner.steamId,
				userId: owner.userId,
			}))
		);
		const page = (await listCardSeries(owner.userId)).find(
			({ id }) => id === 1
		);
		expect(page?.cards.map(({ count }) => count)).toEqual(cards.map(() => 3));
		const batch = await craftBatch(owner, 1, 1);
		expect(batch).toMatchObject({ crafted: 1, possible: 3 });
		const { job } = await startCardsJob(owner, { key: pressKey(), series: 1 });
		expect(job.total).toBe(2);
		await runBulkJobs();
		expect(await jobRow(job.id)).toMatchObject({ done: 2, status: "done" });
		expect(await ownedOf(owner.userId, cards)).toBe(0);
	});

	test("a big set gives the same crate as a single craft", async () => {
		const owner = await player();
		await seedCards();
		const cards = await Promise.all(
			Array.from({ length: 15 }, (_, i) =>
				makeItem({ legacyId: 3841 + i, type: "Trading Card" })
			)
		);
		await Promise.all(cards.map(({ _id }) => grantItems(owner, _id, 6)));
		const single = await craftSet(owner, 5);
		expect(single).toHaveLength(crateSize(15));
		const batch = await craftBatch(owner, 5, 1);
		expect(batch.message).toContain(
			`into 1 supply crate with ${crateSize(15)} rewards.`
		);
		const { job } = await startCardsJob(owner, { key: pressKey(), series: 5 });
		await runBulkJobs();
		expect(await jobRow(job.id)).toMatchObject({ done: 4, status: "done" });
		// One Legendary item exists, one copy a reward: 3 in each of the 6 crates.
		const best = await StoreItemModel.findOne({
			quality: "Legendary",
			type: { $ne: "Trading Card" },
		}).lean();
		expect(await ownedOf(owner.userId, best ? [best._id] : [])).toBe(18);
	});

	test("an incomplete set starts no job", async () => {
		const owner = await player();
		const [first] = await seedCards();
		await grantItems(owner, String(first));
		await expect(
			startCardsJob(owner, { key: pressKey(), series: 1 })
		).rejects.toMatchObject({ code: "INCOMPLETE_SET" });
	});
});

describe("contracts", () => {
	test("claims each run once and skips one that is not finished", async () => {
		const me = await player();
		// One after the other: they share the items the first one makes.
		const first = await seedContract("Street Sweeper", { category: "job" });
		const second = await seedContract("Quick Cap", { category: "job" });
		const open = await seedContract("Long Night", { category: "job" });
		const ids = [
			await runOf(me, first, "complete"),
			await runOf(me, open, "active"),
			await runOf(me, second, "complete"),
		];
		const userId = String(me.userId);
		const { job } = await startContractsJob(userId, { ids, key: pressKey() });
		await runBulkJobs();
		const row = await jobRow(job.id);
		expect(row).toMatchObject({ done: 2, status: "done", total: 3 });
		expect(row.failed).toMatchObject([{ code: "NOT_COMPLETE", count: 1 }]);
		// Each run pays 2,000 credits and one Name Tag.
		const rewards = row.detail?.kind === "contracts" ? row.detail.rewards : [];
		expect(rewards).toContainEqual({ amount: 4000, kind: "credits" });
		expect(await dropsOf(job.id)).toMatchObject({ copies: 2 });
		expect(await ownedOf(me.userId, [first.itemId])).toBe(2);

		// The same runs again: nothing is paid a second time.
		const again = await startContractsJob(userId, { ids, key: pressKey() });
		await runBulkJobs();
		expect(again.started).toBe(true);
		expect((await jobRow(again.job.id)).done).toBe(0);
		expect(
			(await ProfileModel.findOne({ userId: me.userId }).lean())?.credits
		).toBe(4000);
	});
});

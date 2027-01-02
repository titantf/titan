// What never opens by itself (#2281, ./auto.ts), and a setting turned off in
// between, on a real database.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { mongoose, ProfileModel, UserModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { setAgeChecksForTests } from "../../lib/age-checks";
import { player } from "../../testing/contracts-hub-fixtures";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
// The reward handlers, as in the running server.
await import("../game");
const {
	chatLines,
	expectClosed,
	hourAgo,
	jobsOf,
	joins,
	makeEgg,
	openings,
	playerWith,
	turn,
} = await import("../../testing/auto-open-fixtures");
const { makeChest, makeItem, ownedOf, workOneGroup } = await import(
	"../../testing/bulk-job-fixtures"
);
const { moveFromMarket, moveToMarket } = await import(
	"../inventory/item-gateway"
);
const { holdFromInventory, returnHeld } = await import(
	"../inventory/item-gateway-hold"
);
const { grantItems } = await import("../inventory/testing");
const { TIME_CAPSULE_FUNCTION } = await import("../inventory/time-capsule");
const { sweepArrivals } = await import("./auto");
const { runBulkJobs } = await import("./worker");

setDefaultTimeout(120_000);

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

describe("what stays closed", () => {
	test("everything while the settings are off", async () => {
		const owner = await player();
		const [chest, egg] = [await makeChest(), await makeEgg()];
		await grantItems(owner, chest._id);
		await grantItems(owner, egg._id);
		await expectClosed(owner, chest._id);
		await expectClosed(owner, egg._id);
	});

	test("the other kind: each setting is on its own", async () => {
		const chests = await playerWith("autoOpenChests");
		const egg = await makeEgg();
		await grantItems(chests, egg._id);
		await expectClosed(chests, egg._id);
		const eggs = await playerWith("autoHatchEggs");
		const chest = await makeChest();
		await grantItems(eggs, chest._id);
		await expectClosed(eggs, chest._id);
	});

	test("chests the player had when they turned it on", async () => {
		const owner = await player();
		const chest = await makeChest();
		const old = await grantItems(owner, chest._id, 3);
		await turn(owner, "autoOpenChests", true);
		await expectClosed(owner, chest._id, 3);
		const fresh = await grantItems(owner, chest._id);
		await runBulkJobs();
		expect(await openings(old)).toBe(0);
		expect(await openings(fresh)).toBe(1);
	});

	test("Time Capsules and eggs that summon a boss", async () => {
		const owner = await playerWith("autoOpenChests", "autoHatchEggs");
		const capsule = await makeItem({ function: TIME_CAPSULE_FUNCTION });
		const legend = await makeItem({
			function: "Item_LegendEgg",
			type: "Legend Egg",
		});
		await grantItems(owner, capsule._id);
		await grantItems(owner, legend._id);
		await expectClosed(owner, capsule._id);
		await expectClosed(owner, legend._id);
	});

	test("what comes back from a cancelled listing or trade", async () => {
		const owner = await player();
		const chest = await makeChest();
		const [listed, held] = await grantItems(owner, chest._id, 2);
		await turn(owner, "autoOpenChests", true, hourAgo());
		const id = new mongoose.Types.ObjectId();
		await withTransaction(async (session) => {
			const moved = await moveToMarket(
				{ _id: listed },
				{ id, price: 5 },
				session
			);
			await moveFromMarket(
				{
					_id: id,
					createdAt: new Date(),
					itemId: chest._id,
					price: 5,
					sellerId: owner.userId,
					snapshot: moved?.snapshot,
				},
				owner,
				"unlisted",
				session
			);
		});
		const ref = {
			refId: new mongoose.Types.ObjectId(),
			refType: "Giveaway",
		} as const;
		await withTransaction((session) =>
			holdFromInventory(owner.userId, [String(held)], ref, session)
		);
		await withTransaction((session) => returnHeld(ref, session));
		await expectClosed(owner, chest._id, 2);
	});

	test("chests while a Golden Key waits, and the key stays", async () => {
		const owner = await playerWith("autoOpenChests");
		await joins(owner);
		await ProfileModel.updateOne(
			{ userId: owner.userId },
			{ $set: { goldenKeyAt: new Date() } }
		);
		const chest = await makeChest();
		await grantItems(owner, chest._id, 2);
		await expectClosed(owner, chest._id, 2);
		expect(await chatLines()).toEqual([
			"Your new chest stayed closed in your inventory: a Golden Key waits for a chest you open yourself.",
		]);
		expect(
			await ProfileModel.exists({
				goldenKeyAt: { $exists: true },
				userId: owner.userId,
			})
		).not.toBeNull();
	});

	test("chests of a player who did not say they are 18 or older", async () => {
		setAgeChecksForTests(true);
		try {
			const owner = await playerWith("autoOpenChests");
			const chest = await makeChest();
			const answer = (ageBracket: string) =>
				UserModel.collection.updateOne(
					{ _id: owner.userId },
					{ $set: { ageBracket } },
					{ upsert: true }
				);
			await answer("16plus");
			await grantItems(owner, chest._id);
			await expectClosed(owner, chest._id);
			await answer("18plus");
			await grantItems(owner, chest._id);
			await runBulkJobs();
			expect(await jobsOf(owner)).toMatchObject([{ done: 1 }]);
			expect(await ownedOf(owner.userId, [chest._id])).toBe(1);
		} finally {
			setAgeChecksForTests(false);
		}
	});
});

describe("turned off", () => {
	test("halfway: the rest stays closed", async () => {
		const owner = await playerWith("autoOpenChests");
		const chest = await makeChest();
		await grantItems(owner, chest._id, 30);
		await sweepArrivals();
		await workOneGroup();
		await turn(owner, "autoOpenChests", false);
		await runBulkJobs();
		expect(await ownedOf(owner.userId, [chest._id])).toBe(20);
		expect(await jobsOf(owner)).toMatchObject([
			{ done: 10, status: "stopped", stopping: false },
		]);
		// On again: what stayed closed is what they already had.
		await turn(owner, "autoOpenChests", true);
		await runBulkJobs();
		expect(await ownedOf(owner.userId, [chest._id])).toBe(20);
	});

	test("before anything opened: no chest and no result", async () => {
		const owner = await playerWith("autoOpenChests");
		const chest = await makeChest();
		await grantItems(owner, chest._id, 3);
		await turn(owner, "autoOpenChests", false);
		await expectClosed(owner, chest._id, 3);
	});

	test("off and on again within the wait", async () => {
		const owner = await playerWith("autoOpenChests");
		const chest = await makeChest();
		await grantItems(owner, chest._id, 3);
		await turn(owner, "autoOpenChests", true, new Date(Date.now() + 5));
		await expectClosed(owner, chest._id, 3);
	});
});

// Chests and Pet Eggs that open by themselves (#2281) on a real database: only
// what a player receives with the setting on, never one twice, with the chat
// line and the job a press makes too.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	spyOn,
	test,
} from "bun:test";
import {
	BulkJobDropModel,
	BulkJobModel,
	GamePlayerPushModel,
	InventoryItemModel,
	mongoose,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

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
	waiting,
} = await import("../../testing/auto-open-fixtures");
const { expireClaim, makeChest, mustClaim, ownedOf, workOneGroup } =
	await import("../../testing/bulk-job-fixtures");
const { queueArrivals } = await import("../inventory/auto-open");
const { handOver, moveFromMarket, moveToMarket } = await import(
	"../inventory/item-gateway"
);
const { awardHeld, holdFromInventory } = await import(
	"../inventory/item-gateway-hold"
);
const { unwrapCopy, wrapCopy } = await import("../inventory/item-gateway-wrap");
const { grantItems } = await import("../inventory/testing");
const { sweepArrivals } = await import("./auto");
const { chestsHandler } = await import("./chests");
const { startChestJob } = await import("./start");
const { workJob } = await import("./engine");
const { stopBulkJob } = await import("./views");
const { runBulkJobs } = await import("./worker");

const ONE_CHEST = /^Your chest opened by itself: \w+ .+\.$/u;
const ONE_EGG = /^Your Pet Egg hatched by itself: .+\.$/u;
const MANY_CHESTS = /^25 chests opened by themselves\. Best: .+\.$/u;
const ALL_CHESTS = /^30 chests opened by themselves\./u;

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

describe("with the setting on", () => {
	test("a new chest opens, and its item is there", async () => {
		const owner = await playerWith("autoOpenChests");
		await joins(owner);
		const chest = await makeChest();
		const [id] = await grantItems(owner, chest._id);
		await runBulkJobs();
		expect(await ownedOf(owner.userId, [chest._id])).toBe(0);
		expect(await openings([id])).toBe(1);
		expect(await jobsOf(owner)).toMatchObject([
			{ done: 1, kind: "chests", seen: false, status: "done", total: 1 },
		]);
		const lines = await chatLines();
		expect(
			lines.filter((line) => line.startsWith("Your chest opened"))
		).toEqual([expect.stringMatching(ONE_CHEST)]);
	});

	test("a new Pet Egg hatches", async () => {
		const owner = await playerWith("autoHatchEggs");
		await joins(owner);
		const egg = await makeEgg();
		await grantItems(owner, egg._id);
		await runBulkJobs();
		expect(await ownedOf(owner.userId, [egg._id])).toBe(0);
		expect(
			await InventoryItemModel.countDocuments({
				pet: { $ne: null },
				userId: owner.userId,
			})
		).toBe(1);
		expect(await chatLines()).toEqual([expect.stringMatching(ONE_EGG)]);
	});

	test("many at once are one job and one chat line", async () => {
		const owner = await playerWith("autoOpenChests");
		await joins(owner);
		const chest = await makeChest();
		const ids = await grantItems(owner, chest._id, 25);
		await runBulkJobs();
		expect(await openings(ids)).toBe(25);
		expect(await jobsOf(owner)).toMatchObject([
			{ done: 25, failed: [], status: "done", total: 25 },
		]);
		const lines = await chatLines();
		expect(lines.filter((line) => line.includes("chests opened"))).toEqual([
			expect.stringMatching(MANY_CHESTS),
		]);
	});

	test("an offline player gets the result on the site only", async () => {
		const owner = await playerWith("autoOpenChests");
		await grantItems(owner, (await makeChest())._id);
		await runBulkJobs();
		expect(await jobsOf(owner)).toMatchObject([{ done: 1, seen: false }]);
		expect(await GamePlayerPushModel.countDocuments()).toBe(0);
	});

	test("later chests join the result nobody looked at yet", async () => {
		const owner = await playerWith("autoOpenChests");
		await joins(owner);
		const chest = await makeChest();
		await grantItems(owner, chest._id, 2);
		await runBulkJobs();
		await grantItems(owner, chest._id);
		await runBulkJobs();
		expect(await jobsOf(owner)).toMatchObject([
			{ done: 3, status: "done", total: 3 },
		]);
		const lines = (await chatLines()).filter((line) => line.includes("chest"));
		expect(lines).toHaveLength(2);
		expect(lines[0]).toStartWith("2 chests opened");
		expect(lines[1]).toStartWith("Your chest opened");

		await BulkJobModel.updateMany({}, { $set: { seen: true } });
		await grantItems(owner, chest._id);
		await runBulkJobs();
		expect(await jobsOf(owner)).toMatchObject([
			{ seen: true, total: 3 },
			{ done: 1, seen: false, total: 1 },
		]);
	});

	test("what came first is listed as long as the result", async () => {
		const owner = await playerWith("autoHatchEggs");
		const egg = await makeEgg();
		await grantItems(owner, egg._id);
		await runBulkJobs();
		// As if days went by before the next egg.
		const early = new Date(Date.now() + 86_400_000);
		await BulkJobDropModel.updateMany({}, { $set: { expiresAt: early } });
		await grantItems(owner, egg._id);
		await runBulkJobs();

		const jobs = await jobsOf(owner);
		expect(jobs).toMatchObject([{ done: 2, status: "done" }]);
		// Every pet is a row of its own.
		const drops = await BulkJobDropModel.find().lean();
		expect(drops.map(({ expiresAt }) => expiresAt)).toEqual([
			jobs[0]?.expiresAt,
			jobs[0]?.expiresAt,
		]);
	});

	test("Stop during the last group does not hold back later chests", async () => {
		const owner = await playerWith("autoOpenChests");
		const chest = await makeChest();
		await grantItems(owner, chest._id, 2);
		const open = chestsHandler.work;
		let press: Promise<unknown> | null = null;
		const pressed = spyOn(chestsHandler, "work").mockImplementation(
			async (job, ...rest) => {
				// Once: the group runs again after it met the player's write.
				press ??= stopBulkJob(String(owner.userId), String(job._id));
				await press;
				return await open(job, ...rest);
			}
		);
		try {
			await runBulkJobs();
		} finally {
			pressed.mockRestore();
		}
		expect(await jobsOf(owner)).toMatchObject([
			{ done: 2, status: "done", stopping: true },
		]);

		await grantItems(owner, chest._id);
		await runBulkJobs();
		expect(await ownedOf(owner.userId, [chest._id])).toBe(0);
		expect(await jobsOf(owner)).toMatchObject([
			{ done: 3, status: "done", stopping: false, total: 3 },
		]);
	});
});

describe("every way to get one", () => {
	test("a trade, and a sale on the market", async () => {
		const [from, to] = [await playerWith(), await playerWith("autoOpenChests")];
		const chest = await makeChest();
		const [traded, listed] = await grantItems(from, chest._id, 2);
		const ref = { id: new mongoose.Types.ObjectId(), type: "TradeOffer" };
		await withTransaction((session) =>
			handOver(
				String(traded),
				from.userId,
				to,
				{ event: "traded", ref },
				session
			)
		);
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
					sellerId: from.userId,
					snapshot: moved?.snapshot,
				},
				to,
				"sold",
				session
			);
		});
		expect(await waiting()).toBe(2);
		await runBulkJobs();
		expect(await ownedOf(to.userId, [chest._id])).toBe(0);
		expect(await jobsOf(to)).toMatchObject([{ done: 2, failed: [] }]);
	});

	test("a prize that was held", async () => {
		const [from, to] = [await playerWith(), await playerWith("autoOpenChests")];
		const chest = await makeChest();
		const ids = await grantItems(from, chest._id);
		const ref = {
			refId: new mongoose.Types.ObjectId(),
			refType: "Giveaway",
		} as const;
		await withTransaction((session) =>
			holdFromInventory(from.userId, ids.map(String), ref, session)
		);
		await withTransaction((session) => awardHeld(ref, to, session));
		await runBulkJobs();
		expect(await ownedOf(to.userId, [chest._id])).toBe(0);
		expect(await jobsOf(to)).toMatchObject([{ done: 1 }]);
	});

	test("a present opens after its new owner unwrapped it", async () => {
		const [from, to] = [await playerWith(), await playerWith("autoOpenChests")];
		const chest = await makeChest();
		const [id] = await grantItems(from, chest._id);
		const ref = { id: new mongoose.Types.ObjectId(), type: "TradeOffer" };
		await withTransaction(async (session) => {
			await wrapCopy(String(id), from.userId, ref, session);
			await handOver(
				String(id),
				from.userId,
				to,
				{ event: "traded", ref },
				session
			);
		});
		await expectClosed(to, chest._id);
		await withTransaction((session) =>
			unwrapCopy(String(id), to.userId, () => null, session)
		);
		await runBulkJobs();
		expect(await openings([id])).toBe(1);
	});
});

describe("never twice, never lost", () => {
	test("the same chest queued twice opens once", async () => {
		const owner = await playerWith("autoOpenChests");
		const chest = await makeChest();
		const [id] = await grantItems(owner, chest._id);
		await withTransaction((session) =>
			queueArrivals(
				[{ _id: id, itemId: chest._id, userId: owner.userId }],
				session
			)
		);
		expect(await waiting()).toBe(2);
		await Promise.all([runBulkJobs(), runBulkJobs()]);
		expect(await openings([id])).toBe(1);
		expect(await jobsOf(owner)).toMatchObject([
			{ done: 1, failed: [], total: 1 },
		]);
	});

	test("a restart halfway goes on where it was", async () => {
		const owner = await playerWith("autoOpenChests");
		await joins(owner);
		const chest = await makeChest();
		const ids = await grantItems(owner, chest._id, 30);
		await sweepArrivals();
		await workOneGroup();
		// The server dies in the middle of the job: its claim runs out.
		const dead = await mustClaim();
		await expireClaim(String(dead._id));
		await runBulkJobs();
		await workJob(dead);
		expect(await openings(ids)).toBe(30);
		expect(await jobsOf(owner)).toMatchObject([
			{ done: 30, failed: [], status: "done" },
		]);
		const lines = await chatLines();
		expect(lines.filter((line) => line.includes("opened by"))).toEqual([
			expect.stringMatching(ALL_CHESTS),
		]);
	});

	test("a chest opened by hand first is left out", async () => {
		const owner = await playerWith("autoOpenChests");
		const chest = await makeChest();
		const [first, second] = await grantItems(owner, chest._id, 2);
		await InventoryItemModel.deleteOne({ _id: first });
		await runBulkJobs();
		expect(await openings([second])).toBe(1);
		expect(await jobsOf(owner)).toMatchObject([
			{ done: 1, failed: [], total: 1 },
		]);
	});

	test("chests that arrive during a player's own opening wait for its end", async () => {
		const owner = await player();
		const chest = await makeChest();
		await grantItems(owner, chest._id, 20);
		const { job } = await startChestJob(owner, {
			key: crypto.randomUUID(),
			pick: { count: 20 },
		});
		await turn(owner, "autoOpenChests", true, hourAgo());
		await grantItems(owner, chest._id, 2);
		await sweepArrivals();
		expect(await waiting()).toBe(2);
		await runBulkJobs();
		await runBulkJobs();
		const jobs = await jobsOf(owner);
		expect(jobs).toMatchObject([
			{ autoAt: null, done: 20, status: "done" },
			{ done: 2, status: "done" },
		]);
		expect(String(jobs[0]?._id)).toBe(job.id);
	});
});

// Bulk chest openings on a real database: every chest is used once and gave
// one drop, also when a worker dies half way or two work on one job; refused
// chests are skipped with their reason; Stop keeps what was done; the XP is
// what opening the same chests on the page paid.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	BulkJobDropModel,
	InventoryItemModel,
	mongoose,
	RANDOM_WEAPON_SETTINGS_KEY,
	RandomWeaponSettingsModel,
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
	dropsOf,
	expireClaim,
	jobRow,
	makeChest,
	makeEmptyChest,
	makeItem,
	mustClaim,
	ownedOf,
	pressKey,
	workOneGroup,
} = await import("../../testing/bulk-job-fixtures");
const { payChestOpens } = await import("../arcade/play-reward");
const { grantItems } = await import("../inventory/testing");
const { claimJob } = await import("./claims");
const { saveDrops, stored, tallyDrops } = await import("./drops");
const { workJob } = await import("./engine");
const { addPlay } = await import("./pay");
const { startChestJob } = await import("./start");
const { listBulkDrops, stopBulkJob } = await import("./views");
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

/** A player with `count` chests and the job that opens all of them. */
async function startOpening(count: number) {
	const owner = await player();
	const chest = await makeChest();
	await grantItems(owner, chest._id, count);
	const { job } = await startChestJob(owner, {
		key: pressKey(),
		pick: { count },
	});
	return { chestId: chest._id, id: job.id, owner };
}

type Opening = Awaited<ReturnType<typeof startOpening>>;

/** Every chest was used and gave one drop, and the player has the drops. */
async function expectAllOpenedOnce(
	{ chestId, id, owner }: Opening,
	count: number
) {
	const job = await jobRow(id);
	expect(job).toMatchObject({ done: count, failed: [], status: "done" });
	expect(await ownedOf(owner.userId, [chestId])).toBe(0);
	const drops = await dropsOf(id);
	expect(drops.normal).toBe(count);
	expect(await ownedOf(owner.userId, drops.itemIds)).toBe(drops.copies);
}

describe("opening", () => {
	test("chests used equals drops given", async () => {
		const opening = await startOpening(25);
		await runBulkJobs();
		await expectAllOpenedOnce(opening, 25);
		const job = await jobRow(opening.id);
		expect(job.best?.count).toBe(1);
		expect(job.finishedAt).not.toBeNull();
		expect(job.lockToken).toBeNull();
	});

	test("a dead worker's job goes on when its claim runs out", async () => {
		const opening = await startOpening(25);
		await workOneGroup();
		expect((await jobRow(opening.id)).done).toBe(10);
		const dead = await mustClaim();
		// Nobody else gets it while the claim lasts.
		expect(await claimJob()).toBeNull();
		await expireClaim(opening.id);
		await runBulkJobs();
		await expectAllOpenedOnce(opening, 25);
		// The first worker was only slow: it may not touch the job any more.
		await workJob(dead);
		await expectAllOpenedOnce(opening, 25);
	});

	test("two workers on one job open no chest twice", async () => {
		const opening = await startOpening(25);
		const slow = await mustClaim();
		await expireClaim(opening.id);
		await Promise.all([workJob(slow), runBulkJobs()]);
		// Whoever lost left the job to the other one.
		await expectAllOpenedOnce(opening, 25);
	});
});

test("a painted find is a row of its own and keeps its paint (#5113)", async () => {
	const { id, owner } = await startOpening(1);
	await runBulkJobs();
	const found = await BulkJobDropModel.findOne({ jobId: id }).lean();
	const item = { ...found?.item, itemId: "painted-hat" };
	const paint = {
		at: "2026-12-29T00:00:00.000Z",
		key: "custom",
		spec: "FF0000",
	};
	const drops = tallyDrops([{ item }, { item, paint }, { item, paint }]);
	const job = await jobRow(id);
	await withTransaction((session) => saveDrops(job._id, drops, session));
	const { items } = await listBulkDrops(String(owner.userId), id, {
		limit: 10,
		page: 1,
	});
	const rows = items.filter((row) => row.item.itemId === "painted-hat");
	expect(rows.map(({ count, paint: coat }) => [count, coat])).toEqual([
		[1, undefined],
		[2, paint],
	]);
});

describe("weapons with random stats (#1838)", () => {
	test("every weapon is a drop under its own name", async () => {
		await RandomWeaponSettingsModel.create({
			key: RANDOM_WEAPON_SETTINGS_KEY,
			settings: { chests: { chancePct: 100 } },
		});
		const opening = await startOpening(12);
		await runBulkJobs();
		await expectAllOpenedOnce(opening, 12);
		const copies = await InventoryItemModel.find({
			"weapon.source": "chest",
		}).lean();
		expect(copies).toHaveLength(12);
		const drops = await BulkJobDropModel.find({ jobId: opening.id }).lean();
		expect(new Set(drops.map(({ item }) => item.name))).toEqual(
			new Set(copies.map(({ weapon }) => weapon?.title ?? ""))
		);
	});
});

describe("refused chests", () => {
	test("chosen ones are skipped with their reason", async () => {
		const owner = await player();
		const chest = await makeChest();
		const other = await makeItem();
		const chests = await grantItems(owner, chest._id, 11);
		const [notAChest] = await grantItems(owner, other._id);
		const gone = new mongoose.Types.ObjectId();
		const ids = [...chests.slice(0, 3), notAChest, gone, ...chests.slice(3)];
		const { job } = await startChestJob(owner, {
			key: pressKey(),
			pick: { ids: ids.map(String) },
		});
		await runBulkJobs();
		const row = await jobRow(job.id);
		expect(row).toMatchObject({ done: 11, status: "done", total: 13 });
		expect(row.failed).toMatchObject([
			{ code: "NOT_A_CHEST", count: 1 },
			{ code: "ITEM_NOT_FOUND", count: 1 },
		]);
		expect(await ownedOf(owner.userId, [chest._id])).toBe(0);
		expect(await ownedOf(owner.userId, [other._id])).toBe(1);
		expect((await dropsOf(job.id)).normal).toBe(11);
	});

	test("by count: a chest with nothing in it is kept and not tried again", async () => {
		const owner = await player();
		const chest = await makeChest();
		// Nothing Legendary or Mythic exists, so it cannot be opened.
		const empty = await makeEmptyChest("Legendary");
		await grantItems(owner, chest._id, 10);
		await grantItems(owner, empty._id, 2);
		const { job } = await startChestJob(owner, {
			key: pressKey(),
			pick: { count: 12 },
		});
		await runBulkJobs();
		const row = await jobRow(job.id);
		expect(row).toMatchObject({ done: 10, status: "done" });
		expect(row.failed).toMatchObject([{ code: "CHEST_EMPTY", count: 2 }]);
		expect(await ownedOf(owner.userId, [empty._id])).toBe(2);
	});
});

describe("ending early", () => {
	test("Stop keeps what was done and pays it", async () => {
		const { chestId, id, owner } = await startOpening(25);
		await workOneGroup();
		const stopping = await stopBulkJob(String(owner.userId), id);
		expect(stopping).toMatchObject({ status: "running", stopping: true });
		await runBulkJobs();
		const job = await jobRow(id);
		expect(job).toMatchObject({ done: 10, status: "stopped", stopping: true });
		const other = await player();
		expect(job.play).toEqual(stored(await payChestOpens(other.userId, 10)));
		expect(await ownedOf(owner.userId, [chestId])).toBe(15);
		expect((await dropsOf(id)).normal).toBe(10);
	});

	test("no chests left: stopped, but not by the player", async () => {
		const { chestId, id } = await startOpening(12);
		await InventoryItemModel.deleteMany({ itemId: chestId });
		await runBulkJobs();
		expect(await jobRow(id)).toMatchObject({
			done: 0,
			play: null,
			status: "stopped",
			stopping: false,
		});
	});
});

describe("play XP", () => {
	test("the same as opening them on the page", async () => {
		const { id } = await startOpening(30);
		await runBulkJobs();
		const other = await player();
		const paid = await payChestOpens(other.userId, 30);
		expect((await jobRow(id)).play).toEqual(stored(paid));
	});

	test("paid per 100 chests, up to the daily cap", async () => {
		const { id } = await startOpening(120);
		await runBulkJobs();
		const other = await player();
		// The page asked for at most 100 at once.
		const first = await payChestOpens(other.userId, 100);
		const rest = await payChestOpens(other.userId, 20);
		const { play } = await jobRow(id);
		expect(play).toEqual(stored(addPlay(first, rest)));
		expect(play?.capped).toBe(true);
	});
});

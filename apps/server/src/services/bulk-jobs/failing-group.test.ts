// Bulk jobs whose groups fail for a reason of our own (#1721), on a real
// database: one broken chest is skipped and kept while the rest opens, a job
// where nothing goes through ends instead of trying for ever, also when only
// the XP can not be paid, and Stop does not wait for the next try.
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	type Mock,
	setDefaultTimeout,
	spyOn,
	test,
} from "bun:test";
import { BULK_FAULT_CODE } from "@hype/contracts/bulk-jobs";
import { BulkJobModel, mongoose } from "@hype/db";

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
const { dropsOf, jobRow, makeChest, mustClaim, ownedOf, pressKey } =
	await import("../../testing/bulk-job-fixtures");
const { grantItems } = await import("../inventory/testing");
const playReward = await import("../arcade/play-reward");
const { chestsHandler } = await import("./chests");
const { workJob } = await import("./engine");
const { startChestJob } = await import("./start");
const { stopBulkJob } = await import("./views");
const { runBulkJobs } = await import("./worker");

setDefaultTimeout(60_000);

const CHESTS = 25;
/** More tries than any job may take. */
const MANY_TRIES = 60;

let broken: Mock<typeof chestsHandler.work> | null = null;

/** Opening one of `ids` fails, as a bug or the database would make it. */
function breakChests(isBroken: (id: string) => boolean): void {
	const open = chestsHandler.work;
	broken = spyOn(chestsHandler, "work").mockImplementation(
		(job, owner, ids, session) =>
			ids.some(isBroken)
				? Promise.reject(new Error("test: this chest does not open"))
				: open(job, owner, ids, session)
	);
}

const mend = () => {
	broken?.mockRestore();
	broken = null;
};

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	await resetTestDatabase();
});

beforeEach(async () => {
	await clearTestDatabase();
});

afterEach(mend);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

/** A player with 25 chests and the job that opens all of them. */
async function startOpening() {
	const owner = await player();
	const chest = await makeChest();
	const chests = await grantItems(owner, chest._id, CHESTS);
	const { job } = await startChestJob(owner, {
		key: pressKey(),
		pick: { count: CHESTS },
	});
	return { chestId: chest._id, chests: chests.map(String), id: job.id, owner };
}

/** Works on the job until it ends, without the waits between two tries. */
async function workToTheEnd(id: string) {
	for (let turn = 0; turn < MANY_TRIES; turn += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: one try after the other
		const job = await jobRow(id);
		if (job.status !== "running") {
			return job;
		}
		await BulkJobModel.updateOne(
			{ _id: id },
			{ $set: { nextAt: new Date(0) } }
		);
		await workJob(await mustClaim());
	}
	throw new Error("the job never ended");
}

describe("a group that keeps failing", () => {
	test("one broken chest is skipped and kept, the others open", async () => {
		const { chestId, chests, id, owner } = await startOpening();
		const [, , , , bad] = chests;
		breakChests((chest) => chest === bad);
		const job = await workToTheEnd(id);
		expect(job).toMatchObject({ done: CHESTS - 1, status: "done", tries: 0 });
		expect(job.failed).toMatchObject([{ code: BULK_FAULT_CODE, count: 1 }]);
		expect(job.failedIds.map(String)).toEqual([String(bad)]);
		expect(await ownedOf(owner.userId, [chestId])).toBe(1);
		const drops = await dropsOf(id);
		expect(drops.normal).toBe(CHESTS - 1);
		expect(await ownedOf(owner.userId, drops.itemIds)).toBe(drops.copies);
	});

	test("a short failure costs nothing: every chest opens", async () => {
		const { chestId, id, owner } = await startOpening();
		breakChests(() => true);
		await workJob(await mustClaim());
		expect(await jobRow(id)).toMatchObject({
			done: 0,
			failed: [],
			status: "running",
			tries: 1,
		});
		mend();
		const job = await workToTheEnd(id);
		expect(job).toMatchObject({ done: CHESTS, failed: [], status: "done" });
		expect(await ownedOf(owner.userId, [chestId])).toBe(0);
		expect((await dropsOf(id)).normal).toBe(CHESTS);
	});

	test("when nothing goes through it ends, and a new press may start", async () => {
		const { chestId, id, owner } = await startOpening();
		breakChests(() => true);
		const job = await workToTheEnd(id);
		expect(job).toMatchObject({
			done: 0,
			play: null,
			status: "stopped",
			stopping: false,
		});
		expect(job.failed).toMatchObject([{ code: BULK_FAULT_CODE }]);
		expect(await ownedOf(owner.userId, [chestId])).toBe(CHESTS);
		mend();
		const again = await startChestJob(owner, {
			key: pressKey(),
			pick: { count: CHESTS },
		});
		expect(again.started).toBe(true);
		expect(await workToTheEnd(again.job.id)).toMatchObject({
			done: CHESTS,
			status: "done",
		});
	});
});

describe("XP that can not be paid", () => {
	let grant: Mock<typeof playReward.grantArcadePlay> | null = null;

	const breakPay = () => {
		grant = spyOn(playReward, "grantArcadePlay").mockImplementation(() =>
			Promise.reject(new Error("test: the XP can not be paid"))
		);
	};

	afterEach(() => {
		grant?.mockRestore();
		grant = null;
	});

	test("the job ends, every chest is open and a new press may start", async () => {
		const { chestId, id, owner } = await startOpening();
		breakPay();
		expect(await workToTheEnd(id)).toMatchObject({
			done: CHESTS,
			play: null,
			status: "done",
			unpaid: CHESTS,
		});
		expect(await ownedOf(owner.userId, [chestId])).toBe(0);
		await grantItems(owner, chestId, CHESTS);
		const again = await startChestJob(owner, {
			key: pressKey(),
			pick: { count: CHESTS },
		});
		expect(again.started).toBe(true);
	});

	test("a stopped job ends when a payment in the middle of it keeps failing", async () => {
		const { id, owner } = await startOpening();
		await BulkJobModel.updateOne({ _id: id }, { $set: { unpaid: 100 } });
		breakPay();
		await workJob(await mustClaim());
		await stopBulkJob(String(owner.userId), id);
		expect(await workToTheEnd(id)).toMatchObject({
			done: 0,
			status: "stopped",
			stopping: true,
			unpaid: 100,
		});
	});

	test("a short failure costs nothing: the XP comes with the next try", async () => {
		const { id } = await startOpening();
		breakPay();
		await workJob(await mustClaim());
		expect((await jobRow(id)).status).toBe("running");
		grant?.mockRestore();
		const job = await workToTheEnd(id);
		expect(job).toMatchObject({ done: CHESTS, status: "done", unpaid: 0 });
		expect(job.play?.xp).toBeGreaterThan(0);
	});
});

test("Stop ends a job that waits for its next try at once", async () => {
	const { chestId, id, owner } = await startOpening();
	await BulkJobModel.updateOne(
		{ _id: id },
		{ $set: { nextAt: new Date(Date.now() + 60_000), tries: 5 } }
	);
	await runBulkJobs();
	expect((await jobRow(id)).status).toBe("running");
	await stopBulkJob(String(owner.userId), id);
	await runBulkJobs();
	expect(await jobRow(id)).toMatchObject({
		done: 0,
		status: "stopped",
		stopping: true,
	});
	expect(await ownedOf(owner.userId, [chestId])).toBe(CHESTS);
});

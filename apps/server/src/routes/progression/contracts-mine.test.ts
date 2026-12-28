// GET /contracts/mine, the contracts list of the phone app: only the runs a
// player still holds, with the clock and the score the /contracts page shows.
import {
	afterAll,
	beforeAll,
	beforeEach,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import type { MyContract } from "@hype/contracts/progression";
import { ContractRunModel, ContractTaskModel, mongoose } from "@hype/db";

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
import { hubHarness } from "../../testing/hub-harness";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
const { card, hubOf, send } = await hubHarness();

setDefaultTimeout(60_000);

const DAY = 86_400_000;

type Player = Awaited<ReturnType<typeof player>>;

const mine = async (me: Player) => {
	const res = await send("GET", "/contracts/mine", me.userId);
	expect(res.status).toBe(200);
	return ((await res.json()) as { items: MyContract[] }).items;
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

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

test("an active run has the clock of the hub and a name for every task", async () => {
	const me = await player();
	const job = await seedContract("Street Sweeper", { category: "job" });
	const id = await runOf(me, job, "active");
	const [run, ...rest] = await mine(me);
	expect(rest).toEqual([]);
	expect(run).toMatchObject({
		completed: false,
		contract: { name: "Street Sweeper" },
		id,
		scoreGoal: 0,
		status: "active",
		tasks: [{ goal: 5, progress: 2 }],
	});
	// The seeded task has no label of its own.
	expect(run?.tasks[0]?.description).not.toBe("");
	expect(Date.parse(run?.deadline ?? "")).toBe(
		Date.parse(run?.acceptedAt ?? "") + DAY
	);
	const hub = await hubOf(await send("GET", "/hub", me.userId));
	const onSite = card(hub.contracts, id);
	expect(run?.deadline).toBe(onSite?.deadline ?? "");
	expect(run?.graceEndsAt).toBe(onSite?.graceEndsAt ?? "");
});

test("a task says the conditions of its rule", async () => {
	const me = await player();
	const job = await seedContract("Street Sweeper", { category: "job" });
	const id = await runOf(me, job, "active");
	expect((await mine(me))[0]?.tasks[0]?.notes).toEqual([]);
	await ContractTaskModel.updateOne(
		{ runId: id },
		{
			$set: {
				filter: {
					maps: { any: [{ match: "exact", pattern: "cp_dustbowl" }] },
					v: 1,
				},
			},
		}
	);
	const notes = (await mine(me))[0]?.tasks[0]?.notes;
	expect(notes).toHaveLength(1);
	expect(notes?.[0]).toContain("Dustbowl");
});

test("a finished run is listed until it is claimed", async () => {
	const me = await player();
	const job = await seedContract("Street Sweeper", { category: "job" });
	const id = await runOf(me, job, "complete");
	expect(await mine(me)).toMatchObject([
		{ completed: true, graceEndsAt: null, id, status: "complete" },
	]);
});

test("runs that are over are not listed", async () => {
	const me = await player();
	const job = await seedContract("Street Sweeper", { category: "job" });
	for (const status of ["rewarded", "abandoned", "overdue", "expired"]) {
		// biome-ignore lint/performance/noAwaitInLoops: one run after another
		const id = await runOf(me, job, "active");
		await ContractRunModel.updateOne({ _id: id }, { $set: { status } });
	}
	expect(await mine(me)).toEqual([]);
});

test("a score contract sends its score, and nobody sees another player's run", async () => {
	const me = await player();
	const other = await player();
	const job = await seedContract("Score", { category: "job", scoreGoal: 100 });
	const id = await runOf(me, job, "active");
	await ContractRunModel.updateOne({ _id: id }, { $set: { score: 40 } });
	expect(await mine(me)).toMatchObject([{ score: 40, scoreGoal: 100 }]);
	expect(await mine(other)).toEqual([]);
});

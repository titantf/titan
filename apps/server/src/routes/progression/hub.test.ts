// The contracts hub over HTTP: the read (visitor and player), and the actions
// that run the game handlers from the website. Abuse cases: a second claim,
// someone else's run, a drop without the credits, a quest the player does not
// hold, a second report. Every value change is booked once, against the run.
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
	ContractsHubSchema,
	HubClaimResultSchema,
	HubDropResultSchema,
	HubTakeResultSchema,
} from "@hype/contracts/contracts-hub";
import {
	ContractRunModel,
	InventoryItemModel,
	LedgerEntryModel,
	mongoose,
	ProfileModel,
	QuestReportModel,
	ServerLogModel,
} from "@hype/db";
import { contractAbandonFeeCents } from "@hype/game-contract";
import {
	player,
	questOf,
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
const { app, card, codeOf, hubOf, send } = await hubHarness();
const { restockContractsJob } = await import("../../jobs/pkg-progression");

setDefaultTimeout(60_000);

const DAY = 86_400_000;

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

describe("GET /hub", () => {
	test("a visitor sees the board, nothing locked, with the restock time", async () => {
		await seedContract("Street Sweeper", { category: "job" }, 2);
		await seedContract("Rank S", {
			category: "class",
			minLevel: 50,
			tier: "s",
		});
		const res = await send("GET", "/hub", null);
		expect(res.status).toBe(200);
		const hub = await hubOf(res);
		expect(hub.viewer).toBeNull();
		expect(hub.contracts.map((c) => c.status)).toEqual(["offered", "offered"]);
		const street = hub.contracts.find((c) => c.name === "Street Sweeper");
		expect(street).toMatchObject({
			dropFeeCents: null,
			dropFees: { overdueCents: 19_500, startCents: 11_232 },
			kind: "job",
			lateFeeCents: 1950,
			timeLimitSeconds: 86_400,
		});
		expect(street?.rewards).toEqual([
			{ amount: 2000, kind: "credits" },
			{
				amount: 1,
				item: {
					id: expect.any(String),
					image: "images/items/tag.png",
					name: "Name Tag",
					quality: "Rare",
				},
				kind: "item",
			},
		]);
		expect(street?.tasks[0]?.rule).toMatchObject({
			module: "kill",
			moduleClass: "count",
			moduleDescription: "Kill a player",
		});
		const restock = new Date(hub.jobs.nextRestockAt);
		expect(restock.getUTCHours()).toBe(0);
		expect(restock.getTime() - Date.now()).toBeLessThanOrEqual(DAY);
		expect(restockContractsJob.schedule).toBe("0 0 * * *");
	});

	test("a player sees runs, quests, locks and the side count", async () => {
		const me = await player(500, 0);
		const job = await seedContract("Street Sweeper", { category: "job" });
		await seedContract("Rank S", {
			category: "class",
			minLevel: 50,
			tier: "s",
		});
		const runId = await runOf(me, job, "active");
		const { playerQuestId } = await questOf(me);
		const hub = await hubOf(await send("GET", "/hub", me.userId));
		expect(hub.viewer).toMatchObject({
			credits: 500,
			userId: String(me.userId),
		});
		expect(hub.side).toEqual({ perDay: 6, today: 0 });
		const run = card(hub.contracts, runId);
		expect(run).toMatchObject({
			dropFees: { overdueCents: 19_500, startCents: 11_232 },
			kind: "job",
			playedSeconds: 1200,
			score: 0,
			status: "active",
		});
		expect(run?.dropFeeCents).toBeGreaterThan(0);
		expect(new Date(run?.graceEndsAt ?? 0).getTime()).toBe(
			new Date(run?.deadline ?? 0).getTime() + 2 * DAY
		);
		const quest = card(hub.contracts, playerQuestId);
		expect(quest).toMatchObject({ kind: "quest", pinned: false, reports: 0 });
		expect(quest?.tasks[0]).toMatchObject({
			goal: 25,
			label: "Kill 25 medics (real players)",
			progress: 3,
		});
		const locked = hub.contracts.find((c) => c.status === "locked");
		expect(locked?.lockedReason).toBe("Needs level 50. You are level 1.");
		expect(locked?.tier).toBe("s");
	});
});

describe("claim and drop", () => {
	test("a claim pays once, books the run, and only for its owner", async () => {
		const me = await player(0);
		const other = await player(0);
		const job = await seedContract("Street Sweeper", { category: "job" });
		const runId = await runOf(me, job, "complete");
		const stolen = await send(
			"POST",
			`/hub/contracts/${runId}/claim`,
			other.userId
		);
		expect(stolen.status).toBe(409);
		expect(await codeOf(stolen)).toBe("NOT_COMPLETE");
		const [a, b] = await Promise.all([
			send("POST", `/hub/contracts/${runId}/claim`, me.userId),
			send("POST", `/hub/contracts/${runId}/claim`, me.userId),
		]);
		expect([a.status, b.status].sort()).toEqual([200, 409]);
		const ok = a.status === 200 ? a : b;
		const body = HubClaimResultSchema.parse(await ok.json());
		expect(body.name).toBe("Street Sweeper");
		expect(body.rewards[0]).toEqual({ amount: 2000, kind: "credits" });
		expect(card(body.hub.contracts, runId)?.status).toBe("rewarded");
		expect(
			(await ProfileModel.findOne({ userId: me.userId }).lean())?.credits
		).toBe(2000);
		expect(
			await InventoryItemModel.countDocuments({ steamId: me.steamId })
		).toBe(1);
		const ledger = await LedgerEntryModel.find({ userId: me.userId })
			.sort({ currency: 1 })
			.lean();
		expect(ledger).toHaveLength(2);
		const ref = { refId: runId, refType: "ContractRun" };
		expect(ledger[0]).toMatchObject({
			delta: 2000,
			reason: "site:contracts.turnIn",
			...ref,
		});
		// The yellow gems of a contract (#184).
		expect(ledger[1]).toMatchObject({
			currency: "yellowgems",
			delta: 5,
			reason: "coloured-gems.earn.contract",
			...ref,
		});
	});

	test("a drop charges the fee once; no credits, no drop; side drops are free", async () => {
		const rich = await player(1_000_000);
		const poor = await player(0);
		const job = await seedContract("Street Sweeper", { category: "job" });
		const side = await seedContract("Quick Cap", { category: "side" });
		const poorRun = await runOf(poor, job, "active");
		const refused = await send(
			"POST",
			`/hub/contracts/${poorRun}/drop`,
			poor.userId
		);
		expect(refused.status).toBe(409);
		expect(await codeOf(refused)).toBe("INSUFFICIENT_FUNDS");
		expect((await ContractRunModel.findById(poorRun).lean())?.status).toBe(
			"active"
		);

		const runId = await runOf(rich, job, "active");
		const [a, b] = await Promise.all([
			send("POST", `/hub/contracts/${runId}/drop`, rich.userId),
			send("POST", `/hub/contracts/${runId}/drop`, rich.userId),
		]);
		expect([a.status, b.status].sort()).toEqual([200, 409]);
		const body = HubDropResultSchema.parse(
			await (a.status === 200 ? a : b).json()
		);
		expect(body.chargedCents).toBeGreaterThan(
			contractAbandonFeeCents(82_000, 3)
		);
		expect(body.chargedCents).toBeLessThanOrEqual(
			contractAbandonFeeCents(82_800, 3)
		);
		const ledger = await LedgerEntryModel.find({ userId: rich.userId }).lean();
		expect(ledger.map((l) => [l.delta, l.reason, l.refType])).toEqual([
			[-body.chargedCents, "site:contracts.abandon", "ContractRun"],
		]);

		const sideRun = await runOf(poor, side, "active", "side");
		await ContractRunModel.updateOne(
			{ _id: poorRun },
			{ $set: { status: "abandoned" } }
		);
		const free = await send(
			"POST",
			`/hub/contracts/${sideRun}/drop`,
			poor.userId
		);
		expect(free.status).toBe(200);
		expect(HubDropResultSchema.parse(await free.json()).chargedCents).toBe(0);
	});
});

describe("quests", () => {
	test("pin and report only a quest the player holds, report once", async () => {
		const me = await player();
		const other = await player();
		const { playerQuestId, questId } = await questOf(me);
		const foreign = await send(
			"PUT",
			`/hub/quests/${playerQuestId}/pin`,
			other.userId,
			{
				pinned: true,
			}
		);
		expect(foreign.status).toBe(404);
		const pinned = await send(
			"PUT",
			`/hub/quests/${playerQuestId}/pin`,
			me.userId,
			{
				pinned: true,
			}
		);
		const hub = ContractsHubSchema.parse(
			((await pinned.json()) as { hub: unknown }).hub
		);
		expect(card(hub.contracts, playerQuestId)?.pinned).toBe(true);

		const empty = await send(
			"POST",
			`/hub/quests/${playerQuestId}/report`,
			me.userId,
			{
				reason: "other",
			}
		);
		expect(empty.status).toBe(400);
		const stranger = await send(
			"POST",
			`/hub/quests/${playerQuestId}/report`,
			other.userId,
			{ reason: "no-count" }
		);
		expect(stranger.status).toBe(404);
		const report = await send(
			"POST",
			`/hub/quests/${playerQuestId}/report`,
			me.userId,
			{
				message: "Kills with the Huntsman do not count",
				reason: "no-count",
			}
		);
		expect(report.status).toBe(200);
		const after = ContractsHubSchema.parse(
			((await report.json()) as { hub: unknown }).hub
		);
		expect(card(after.contracts, playerQuestId)).toMatchObject({
			reportedByMe: true,
			reports: 1,
		});
		const stored = await QuestReportModel.find({ questId }).lean();
		expect(stored.map((r) => r.description)).toEqual([
			"Progress does not count: Kills with the Huntsman do not count",
		]);
		const again = await send(
			"POST",
			`/hub/quests/${playerQuestId}/report`,
			me.userId,
			{
				reason: "too-hard",
			}
		);
		expect(again.status).toBe(409);
		expect(await codeOf(again)).toBe("ALREADY_REPORTED");
	});
});

describe("admin", () => {
	test("side cap and contract game settings: admin only, audited, validated", async () => {
		const admin = await player();
		const { contractId } = await seedContract("Rank S", { category: "job" });
		const denied = await send("GET", "/admin/contracts/config", admin.userId);
		expect(denied.status).toBe(403);
		const put = await send(
			"PUT",
			"/admin/contracts/config",
			admin.userId,
			{ reason: "Weekend event", sidePerDay: 10 },
			"admin"
		);
		expect(await put.json()).toEqual({
			communityMultiplierMax: 1.5,
			communityMultiplierMin: 1,
			places: 3,
			placesPlus: 5,
			sidePerDay: 10,
		});
		// The range of the community reward multiplier (#148): halves, up to x3,
		// and the lowest never above the highest that is stored.
		for (const range of [
			{ communityMultiplierMax: 1.25 },
			{ communityMultiplierMax: 3.5 },
			{ communityMultiplierMin: 0.5 },
			{ communityMultiplierMin: 2 },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const bad = await send(
				"PUT",
				"/admin/contracts/config",
				admin.userId,
				{ ...range, reason: "Weekend event" },
				"admin"
			);
			expect(bad.status).toBe(400);
		}
		const meta = {
			author: "Titan Guild",
			category: "class",
			entryFee: { amount: 500, currency: "credits" },
			level: 5,
			minLevel: 25,
			scoreGoal: 0,
			tier: "s",
			timeLimitSeconds: 604_800,
		};
		const wrong = await send(
			"PUT",
			`/admin/contracts/${contractId}/meta`,
			admin.userId,
			{ meta: { ...meta, category: "job" }, reason: "Rank it" },
			"admin"
		);
		expect(wrong.status).toBe(400);
		const saved = await send(
			"PUT",
			`/admin/contracts/${contractId}/meta`,
			admin.userId,
			{ meta, reason: "Rank it" },
			"admin"
		);
		expect(await saved.json()).toEqual(meta);
		const logs = await ServerLogModel.find({}).lean();
		expect(logs.map((l) => String(l.message ?? ""))).toEqual(
			expect.arrayContaining([
				expect.stringContaining(
					"side contracts per day: 6 to 10 (Weekend event)"
				),
				expect.stringContaining("to class s, level 5, min level 25"),
			])
		);
		const hub = await hubOf(await send("GET", "/hub", null));
		expect(hub.side.perDay).toBe(10);
	});
});

describe("a take whose answer was lost", () => {
	test("the retry gets the answer again, also when the hub is very large", async () => {
		const me = await player(0);
		const job = await seedContract(
			"Street Sweeper",
			{ author: "x".repeat(600 * 1024), category: "job" },
			2
		);
		const key = crypto.randomUUID();
		const take = () =>
			app.request(
				`/api/progression/hub/contracts/${String(job.contractId)}/take`,
				{
					body: "{}",
					headers: {
						"content-type": "application/json",
						"idempotency-key": key,
						"x-test-user": String(me.userId),
					},
					method: "POST",
				}
			);
		const first = await take();
		expect(first.status).toBe(200);
		const answer = await first.text();
		expect(answer.length).toBeGreaterThan(512 * 1024);

		const again = await take();
		expect(again.status).toBe(200);
		const { runId } = HubTakeResultSchema.parse(JSON.parse(answer));
		expect(HubTakeResultSchema.parse(await again.json()).runId).toBe(runId);
		expect(await ContractRunModel.countDocuments({ userId: me.userId })).toBe(
			1
		);
	});
});

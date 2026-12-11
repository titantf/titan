// challenges-contracts domain suite (ARCHITECTURE.md §14.1 "every domain"):
// every event type (applied, rejected, duplicate / lost response / concurrent
// delivery), every counter prefix (exactly-once, ownership, caps, cap at goal,
// completion rewards once), every section (schema + deterministic ETag), the
// server section and the read endpoints. Contracts and the overdue job are in
// challenges-contracts.contracts.test.ts; shared setup in
// challenges-contracts.fixtures.ts.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_challenges-contracts?replicaSet=rs0 \
//      bun test src/services/game/challenges-contracts
import { describe, expect, test } from "bun:test";

import {
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeRewardModel,
	ChallengeSetModel,
	ChallengeSetRewardModel,
	CommunityChallengeContributionModel,
	CommunityChallengeModel,
	CommunityChallengeWeekModel,
	GameCommunityDeltaModel,
	GameCommunityLawModel,
	GameEventModel,
	LedgerEntryModel,
	ProfileModel,
	UserChallengeModel,
} from "@hype/db";
import {
	ChallengeCatalogSchema,
	ChallengesSectionSchema,
	CommunitySectionSchema,
	CommunityServerSectionSchema,
} from "@hype/game-contract";

import { createSimServer } from "../testing/sim";
import { setBonusReached } from "./challenges";
import type { Id } from "./challenges-contracts.fixtures";
import {
	A,
	B,
	counters,
	countTransactions,
	credits,
	DAY,
	dataOf,
	emit,
	items,
	join,
	result,
	resultOf,
	sectionOf,
	seedModules,
	seedStore,
	setupSuite,
	suite,
} from "./challenges-contracts.fixtures";
import { foldPendingCommunityWeeks } from "./community-fold";

setupSuite();

/* ------------------------------- challenges -------------------------------- */

async function seedChallenges(userId: Id, steamId: string) {
	const store = await seedStore();
	const modules = await seedModules();
	const category = await ChallengeCategoryModel.create({
		description: "Kill things",
		name: "Combat",
	});
	const set = await ChallengeSetModel.create({
		categoryId: category._id,
		description: "Two challenges",
		enabled: true,
		name: "Starter Pack",
		rewardRequirement: 0,
		unlockAt: new Date(Date.now() - DAY),
	});
	const [c1, c2] = await ChallengeModel.insertMany([
		{
			lawModuleId: modules.kill,
			name: "Alpha Kills",
			parameters: "scout!SELF",
			points: 10,
			setId: set._id,
			unlockAt: new Date(Date.now() - DAY),
		},
		{
			lawModuleId: modules.damage,
			name: "Beta Damage",
			points: 1000,
			setId: set._id,
			unlockAt: new Date(Date.now() - DAY),
		},
	]);
	await ChallengeRewardModel.create([
		{ challengeId: c1?._id, itemId: store.get(2301), quantity: 5 },
		{ challengeId: c1?._id, itemId: store.get(5000), quantity: 1 },
	]);
	await ChallengeSetRewardModel.create({
		itemId: store.get(2303),
		quantity: 25,
		setId: set._id,
	});
	const [u1, u2] = await UserChallengeModel.insertMany([
		{ challengeId: c1?._id, setId: set._id, steamId, userId },
		{ challengeId: c2?._id, setId: set._id, steamId, userId },
	]);
	return { set, u1: String(u1?._id), u2: String(u2?._id) };
}

describe("challenges", () => {
	test("section lists live challenges with module and filter, deterministic", async () => {
		const userId = await join(A);
		const { u1, u2 } = await seedChallenges(userId, A);
		const snap = await suite.sim.snapshot(A, { sections: ["challenges"] });
		const section = ChallengesSectionSchema.parse(
			sectionOf(snap, "challenges")
		);
		expect(section.items.map((i) => i.id)).toEqual([u1, u2]);
		expect(section.items[0]?.module).toBe("kill");
		expect(section.items[0]?.filter.self?.classes).toEqual(["scout"]);
		expect(section.items[1]?.goal).toBe(1000);
		const again = await suite.sim.snapshot(A, {
			etag: snap.etag ?? "",
			sections: ["challenges"],
		});
		expect(again.status).toBe(304);
	});

	test("pin: applied, duplicate, foreign id rejected", async () => {
		const userId = await join(A);
		const { u1 } = await seedChallenges(userId, A);
		const row = suite.sim.emit("challenges.pin", A, {
			pinned: true,
			userChallengeId: u1,
		});
		const first = await suite.sim.flush({ duplicate: true });
		const replies = first.responses.map((r) => r.body?.results[0]?.status);
		expect(replies).toEqual(["applied", "duplicate"]);
		expect(first.results.get(suite.sim.eventId(row.seq))?.status).toBe(
			"duplicate"
		);
		expect((await UserChallengeModel.findById(u1).lean())?.pinned).toBe(true);

		await join(B);
		const foreign = await emit("challenges.pin", B, {
			pinned: true,
			userChallengeId: u1,
		});
		expect(foreign.result?.status).toBe("rejected");
		expect(foreign.result?.code).toBe("NOT_FOUND");
	});

	test("counter: hot progress, exactly once under duplicate and lost response", async () => {
		const userId = await join(A);
		const { u1 } = await seedChallenges(userId, A);
		counters(A, { [`challenge:${u1}`]: 3 });
		const lost = await suite.sim.flush({ dropResponse: true });
		expect(
			lost.responses[0]?.body?.hot[A]?.["challenges.items.0.progress"]
		).toBe("3");
		const retried = await suite.sim.flush({ duplicate: true });
		expect(retried.responses.map((r) => r.body?.results[0]?.status)).toEqual([
			"duplicate",
			"duplicate",
		]);
		expect((await UserChallengeModel.findById(u1).lean())?.progress).toBe(3);
	});

	test("a lost response's notices are replayed with the duplicate answer", async () => {
		// Regression (soak-notices-not-replayed).
		const userId = await join(A);
		const { u1 } = await seedChallenges(userId, A);
		const id = counters(A, { [`challenge:${u1}`]: 50 });
		const lost = await suite.sim.flush({ dropResponse: true });
		const first = (lost.responses[0]?.body?.notices ?? []).filter(
			(n) => n.kind === "challenges.completed"
		);
		expect(first).toHaveLength(1);
		expect(first[0]?.eventId).toBe(id);
		const again = await suite.sim.flush();
		expect(again.results.get(id)?.status).toBe("duplicate");
		const replayed = (again.responses[0]?.body?.notices ?? []).filter(
			(n) => n.kind === "challenges.completed"
		);
		expect(replayed).toEqual(first);
		expect(await credits(A)).toBe(500);
	});

	test("completion grants rewards once and the set bonus when all are done", async () => {
		const userId = await join(A);
		const { u1, u2 } = await seedChallenges(userId, A);
		counters(A, { [`challenge:${u1}`]: 50 });
		const out = await suite.sim.flush({ concurrent: 3 });
		const statuses = out.responses
			.map((r) => r.body?.results[0]?.status)
			.sort();
		expect(statuses).toEqual(["applied", "duplicate", "duplicate"]);
		const notices = out.responses.flatMap((r) => r.body?.notices ?? []);
		// Duplicates replay the stored notice; one event raised it once.
		expect(
			new Set(
				notices
					.filter((n) => n.kind === "challenges.completed")
					.map((n) => n.eventId)
			).size
		).toBe(1);
		const done = await UserChallengeModel.findById(u1).lean();
		expect(done?.status).toBe("completed");
		expect(done?.progress).toBe(10);
		expect(await credits(A)).toBe(500);
		expect(await items(A)).toBe(1);
		// Set bonus: 25 gems when the last challenge of the set completes.
		counters(A, { [`challenge:${u2}`]: 1000 });
		const bonus = await suite.sim.flush();
		const notice = bonus.responses[0]?.body?.notices.find(
			(n) => n.kind === "challenges.completed"
		);
		expect(dataOf<{ set: { name: string } | null }>(notice).set?.name).toBe(
			"Starter Pack"
		);
		const p = await ProfileModel.findOne({ steamId: A }, { gems: 1 }).lean();
		expect(p?.gems).toBe(25);
		const snap = await suite.sim.snapshot(A, { sections: ["challenges"] });
		expect(
			ChallengesSectionSchema.parse(sectionOf(snap, "challenges")).items
		).toHaveLength(0);
	});

	test("foreign, unknown and malformed keys are ignored; deltas are clamped", async () => {
		const userId = await join(A);
		const { u1, u2 } = await seedChallenges(userId, A);
		await join(B);
		const id = counters(B, {
			[`challenge:${u1}`]: 1,
			"challenge:000000000000000000000000": 1,
			"challenge:nope": 1,
		});
		const res = await result(id);
		expect(res?.status).toBe("applied");
		expect(resultOf<{ ignored: string[] }>(res).ignored).toHaveLength(3);
		// Count module (kill) over a 15 s window: at most 120 + 30 points.
		suite.sim.counter(A, `challenge:${u2}`, 999_999);
		suite.sim.flushCounters(A, {
			from: suite.sim.now() - 15,
			to: suite.sim.now(),
		});
		await suite.sim.flush();
		const row = await UserChallengeModel.findById(u2).lean();
		expect(row?.progress).toBe(1000); // damage module: 50 000/min cap → goal reached
		expect((await UserChallengeModel.findById(u1).lean())?.progress).toBe(0);
	});

	test("set bonus rule", () => {
		expect(setBonusReached(0, 3, 3)).toBe(true);
		expect(setBonusReached(0, 2, 3)).toBe(false);
		expect(setBonusReached(2, 2, 3)).toBe(true);
		expect(setBonusReached(2, 3, 3)).toBe(false);
		expect(setBonusReached(-1, 3, 3)).toBe(false);
	});

	test("GET /challenges/catalog", async () => {
		const userId = await join(A);
		await seedChallenges(userId, A);
		const res = await suite.sim.request("GET", "/challenges/catalog");
		expect(res.status).toBe(200);
		const body = ChallengeCatalogSchema.parse(await res.json());
		expect(body.categories[0]?.name).toBe("Combat");
		expect(body.sets[0]?.name).toBe("Starter Pack");
		const etag = res.headers.get("etag") ?? "";
		const again = await suite.sim.request(
			"GET",
			"/challenges/catalog",
			undefined,
			{
				"if-none-match": etag,
			}
		);
		expect(again.status).toBe(304);
	});
});

/* -------------------------------- quick win -------------------------------- */

describe("challenges.quick.win", () => {
	test("pays $10–30 once per round key", async () => {
		await join(A);
		await join(B);
		const win = await emit("challenges.quick.win", A, {
			challengeKey: "r1",
			kind: 4,
		});
		expect(win.result?.status).toBe("applied");
		const { cents } = resultOf<{ cents: number }>(win.result);
		expect(cents).toBeGreaterThanOrEqual(1000);
		expect(cents).toBeLessThanOrEqual(3000);
		expect(await credits(A)).toBe(cents);
		const again = await emit("challenges.quick.win", B, { challengeKey: "r1" });
		expect(again.result?.code).toBe("ALREADY_WON");
		expect(await credits(B)).toBe(0);
		const ledger = await LedgerEntryModel.countDocuments({});
		expect(ledger).toBe(1);
	});

	test("community servers may not emit value events", async () => {
		const community = await createSimServer(suite.app, { trust: "community" });
		community.connect(A);
		await community.drain();
		const row = community.emit("challenges.quick.win", A, {
			challengeKey: "x",
		});
		const out = await community.flush();
		expect(out.results.get(community.eventId(row.seq))?.status).toBe(
			"rejected"
		);
		expect(await credits(A)).toBe(0);
	});
});

/* -------------------------------- community -------------------------------- */

async function seedWeek(goal = 100) {
	const challenge = await CommunityChallengeModel.create({
		name: "Kill 100 robots",
		points: goal,
	});
	await GameCommunityLawModel.create({
		challengeId: challenge._id,
		filter: { v: 1 },
		module: "kill",
	});
	const week = await CommunityChallengeWeekModel.create({
		challengeId: challenge._id,
		expiresAt: new Date(Date.now() + DAY),
		goal,
		week: 7,
	});
	return String(week._id);
}

describe("community", () => {
	test("counter adds to week and contribution; completion rewards contributors", async () => {
		await seedStore();
		await join(A);
		await join(B);
		const weekId = await seedWeek(100);
		counters(A, { [`community:${weekId}`]: 60 });
		const first = await suite.sim.flush({ duplicate: true });
		expect(first.responses[0]?.body?.hot[A]?.["community.contribution"]).toBe(
			"60"
		);
		counters(B, { [`community:${weekId}`]: 40 });
		await suite.sim.flush();
		const week = await CommunityChallengeWeekModel.findById(weekId).lean();
		expect(week?.progress).toBe(100);
		expect(week?.status).toBe("completed");
		expect(await items(A)).toBe(1);
		expect(await items(B)).toBe(1);
		const snap = await suite.sim.snapshot(A, { sections: ["community"] });
		expect(CommunitySectionSchema.parse(sectionOf(snap, "community"))).toEqual({
			contribution: 60,
			weekId,
		});
	});

	test("a fleet sharing one week does not conflict on the week document", async () => {
		// Regression (soak-community-hotdoc-livelock): every counters.delta used to
		// $inc the shared week inside its snapshot transaction, so concurrent
		// servers aborted each other with WriteConflicts and re-ran their handlers.
		const weekId = await seedWeek(1_000_000);
		const SERVERS = 12;
		const PLAYERS = 4;
		const fleet = await Promise.all(
			Array.from({ length: SERVERS }, () => createSimServer(suite.app))
		);
		const steamIds = fleet.map((_, s) =>
			Array.from(
				{ length: PLAYERS },
				(__, p) => `7656119900${String(s * PLAYERS + p).padStart(7, "0")}`
			)
		);
		await Promise.all(
			fleet.map(async (box, s) => {
				for (const id of steamIds[s] ?? []) {
					box.connect(id, undefined, box.now() - 15);
				}
				await box.heartbeat();
				await box.drain();
			})
		);
		// Count this process's transaction attempts (serverStatus counters are
		// mongod-wide: concurrent suites' aborts would count against this test).
		const attempts = countTransactions();
		let counts: { aborted: number; committed: number };
		try {
			for (let round = 0; round < 3; round += 1) {
				for (const [s, box] of fleet.entries()) {
					for (const id of steamIds[s] ?? []) {
						box.counter(id, `community:${weekId}`, 5);
						box.flushCounters(id);
					}
				}
				// biome-ignore lint/performance/noAwaitInLoops: rounds are sequential, servers concurrent
				const outs = await Promise.all(fleet.map((box) => box.flush()));
				for (const out of outs) {
					for (const r of out.results.values()) {
						expect(`${r.status} ${r.code ?? ""}`).toBe("applied ");
					}
				}
			}
		} finally {
			counts = attempts.stop();
		}
		const { aborted, committed } = counts;
		expect(committed).toBeGreaterThanOrEqual(SERVERS * PLAYERS * 3);
		// The old code aborted several transactions per committed one here.
		expect(aborted).toBeLessThan(committed / 4);
		const week = await CommunityChallengeWeekModel.findById(weekId).lean();
		expect(week?.progress).toBe(SERVERS * PLAYERS * 3 * 5);
		expect(await GameCommunityDeltaModel.countDocuments()).toBe(0);
	});

	test("pending deltas show in the server section and the job folds them", async () => {
		await seedStore();
		await join(A);
		const weekId = await seedWeek(100);
		await GameCommunityDeltaModel.create([
			{ delta: 30, weekId },
			{ delta: 70, weekId },
		]);
		const boot = await suite.sim.request("GET", "/bootstrap");
		const body = (await boot.json()) as { sections: Record<string, unknown> };
		expect(
			CommunityServerSectionSchema.parse(body.sections.community).week?.progress
		).toBe(100);
		expect(await foldPendingCommunityWeeks()).toEqual({ weeks: 1 });
		const week = await CommunityChallengeWeekModel.findById(weekId).lean();
		expect(week?.progress).toBe(100);
		expect(week?.status).toBe("completed");
		expect(await GameCommunityDeltaModel.countDocuments()).toBe(0);
	});

	test("count-module deltas are clamped to the window allowance", async () => {
		await join(A);
		const weekId = await seedWeek(1_000_000);
		suite.sim.counter(A, `community:${weekId}`, 999_999);
		suite.sim.flushCounters(A, {
			from: suite.sim.now() - 15,
			to: suite.sim.now(),
		});
		await suite.sim.flush();
		// kill = count module: 120/min × 0.25 min + 120 burst.
		const week = await CommunityChallengeWeekModel.findById(weekId).lean();
		expect(week?.progress).toBe(150);
		const event = await GameEventModel.findOne({
			type: "counters.delta",
		}).lean();
		expect(event?.clamped).toBe(true);
	});

	test("server section and expired weeks", async () => {
		await join(A);
		const weekId = await seedWeek(100);
		const boot = await suite.sim.request("GET", "/bootstrap");
		const body = (await boot.json()) as { sections: Record<string, unknown> };
		const section = CommunityServerSectionSchema.parse(body.sections.community);
		expect(section.week?.id).toBe(weekId);
		expect(section.week?.module).toBe("kill");
		await CommunityChallengeWeekModel.updateOne(
			{ _id: weekId },
			{ $set: { expiresAt: new Date(Date.now() - 60_000) } }
		);
		const id = counters(A, { [`community:${weekId}`]: 5 });
		const res = await result(id);
		expect(resultOf<{ ignored: string[] }>(res).ignored).toEqual([
			`community:${weekId}`,
		]);
		expect(await CommunityChallengeContributionModel.countDocuments()).toBe(0);
	});
});

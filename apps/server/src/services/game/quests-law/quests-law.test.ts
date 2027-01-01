// quests-law domain suite (ARCHITECTURE.md §14.1 "every domain"): the
// server-side quest drop check (session.start + `quest:` counters), quest
// progress / completion / rewards (gems with autoConvert, battle-pass XP and
// the level-up loop), quests.pin / quests.replace / quests.report, the Quest
// Alter export, team missions, the read endpoints and the sections — each
// value path also under duplicate, concurrent and lost-response delivery.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_quests-law?replicaSet=rs0 \
//      bun test src/services/game/quests-law
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
	GameQuestStateModel,
	LawModuleModel,
	LedgerEntryModel,
	PlayerQuestModel,
	ProfileModel,
} from "@hype/db";
import {
	LawModulesResponseSchema,
	LawServerSectionSchema,
	QUESTS,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import { stepsDuring, timesOf } from "../testing/steps";
import {
	activeQuests,
	hold,
	joined,
	missionDefs,
	noDrop,
	profileOf,
	quest,
	questsSection,
} from "./quests-law.fixtures";

const A = "76561198000004321";
const B = "76561198000000001";

let app: App;

beforeAll(async () => {
	app = await setupGameTests([
		"BattlepassProgress",
		"BattlepassReward",
		"Campaign",
		"Contract",
		"ContractRun",
		"LawModule",
		"PlayerQuest",
		"Quest",
		"QuestReport",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

/* ------------------------------- drop check -------------------------------- */

describe("drop check", () => {
	test("session.start drops one quest, a reconnect inside 3 h does not", async () => {
		await quest();
		await quest();
		const sim = await createSimServer(app);
		await joined(sim, A);
		expect(await activeQuests(A)).toHaveLength(1);
		const state = await GameQuestStateModel.findOne({ steamId: A }).lean();
		expect(state?.lastDropAt).toBeInstanceOf(Date);

		sim.disconnect(A);
		await joined(sim, A);
		expect(await activeQuests(A)).toHaveLength(1);

		const section = await questsSection(sim, A);
		expect(section.items).toHaveLength(1);
		expect(section.nextDropAt).toBe(
			Math.floor((state?.lastDropAt?.getTime() ?? 0) / 1000) +
				QUESTS.dropIntervalSeconds
		);
		expect(section.items[0]?.code).toBe("kill");
	});

	test("drops again after 3 h through the quest:drop tick, never above 5 active", async () => {
		const ids = await Promise.all(Array.from({ length: 7 }, () => quest()));
		expect(ids).toHaveLength(7);
		const sim = await createSimServer(app);
		await joined(sim, A);
		const p = await profileOf(A);
		for (let i = 0; i < 6; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: each check depends on the previous one
			await GameQuestStateModel.updateOne(
				{ userId: p?.userId },
				{ $set: { lastDropAt: new Date(Date.now() - 4 * 3_600_000) } }
			);
			sim.counter(A, "quest:drop", 1);
			sim.flushCounters(A);
			await sim.flush();
		}
		expect(await activeQuests(A)).toHaveLength(QUESTS.maxActive);
	});

	test("duplicate and concurrent session.start drop exactly one quest", async () => {
		await quest();
		await quest();
		await quest();
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush({ concurrent: 4 });
		await sim.flush({ duplicate: true });
		expect(await activeQuests(A)).toHaveLength(1);
	});

	test("an outlive quest of a mode with respawns is never dropped (#1491)", async () => {
		await quest({ code: "outlive", filter: { gamemodes: { any: ["MvM"] } } });
		const sim = await createSimServer(app);
		await joined(sim, A);
		expect(await activeQuests(A)).toHaveLength(0);
	});

	test("retired quests are replaced by the check", async () => {
		const old = await quest({ retired: true });
		await quest();
		const sim = await createSimServer(app);
		await joined(sim, A);
		await noDrop(A);
		const id = await hold(A, old);
		sim.counter(A, "quest:drop", 1);
		sim.flushCounters(A);
		await sim.flush();
		const retired = await PlayerQuestModel.findById(id).lean();
		expect(retired?.status).toBe(2);
		const active = await activeQuests(A);
		expect(active.map((q) => String(q.questId))).not.toContain(String(old));
	});
});

/* ----------------------------- progress/rewards ----------------------------- */

describe("quest counters", () => {
	test("progress accumulates, completion rewards once (no battle pass: 2 000 XP + 100 gems)", async () => {
		const q = await quest({ points: 10, reward: 5 });
		const sim = await createSimServer(app);
		await joined(sim, A);
		await noDrop(A);
		const id = await hold(A, q);

		sim.counter(A, `quest:${id}`, 4);
		sim.flushCounters(A);
		await sim.flush();
		expect((await PlayerQuestModel.findById(id).lean())?.progress).toBe(4);
		let section = await questsSection(sim, A);
		const item = section.items.find((i) => i.id === id);
		expect(item?.progress).toBe(4);
		expect(item?.reward).toEqual({ battlepassXp: 0, gems: 100, xp: 2000 });

		const before = await profileOf(A);
		sim.counter(A, `quest:${id}`, 50);
		sim.flushCounters(A);
		const { results } = await sim.flush({ duplicate: true });
		expect([...results.values()].every((r) => r.status !== "retry")).toBe(true);

		const done = await PlayerQuestModel.findById(id).lean();
		expect(done?.status).toBe(1);
		expect(done?.progress).toBe(10);
		const after = await profileOf(A);
		expect((after?.gems ?? 0) - (before?.gems ?? 0)).toBe(100);
		expect((after?.score ?? 0) - (before?.score ?? 0)).toBeGreaterThanOrEqual(
			2000
		);
		expect(after?.stats?.questsCompleted).toBe(1);

		section = await questsSection(sim, A);
		expect(section.completed).toBe(1);
		expect(section.milestone).toBe(1);
		expect(section.lastCompletedAt).not.toBeNull();
		expect(section.items.find((i) => i.id === id)).toBeUndefined();

		// More progress for a completed quest is ignored (no second reward).
		sim.counter(A, `quest:${id}`, 50);
		sim.flushCounters(A);
		await sim.flush();
		expect((await profileOf(A))?.gems).toBe(after?.gems);
	});

	test("two quests finished in one report both pay yellow gems", async () => {
		const first = await quest({ points: 6, reward: 5 });
		const second = await quest({ points: 8, reward: 5 });
		const sim = await createSimServer(app);
		await joined(sim, A);
		await noDrop(A);
		const ids = [await hold(A, first), await hold(A, second)];
		const before = await profileOf(A);
		for (const id of ids) {
			sim.counter(A, `quest:${id}`, 8);
		}
		sim.flushCounters(A);
		await sim.flush({ duplicate: true });
		const after = await profileOf(A);
		expect(after?.stats?.questsCompleted).toBe(2);
		expect((after?.yellowgems ?? 0) - (before?.yellowgems ?? 0)).toBe(4);
	});

	test("the quests of one report are saved together, a finished one is paid once (#4611)", async () => {
		const short = await quest({ points: 6, reward: 5 });
		const long = await quest({ points: 100, reward: 5 });
		const sim = await createSimServer(app);
		await joined(sim, A);
		await noDrop(A);
		const a = await hold(A, short);
		const b = await hold(A, long);
		const before = await profileOf(A);

		sim.counter(A, `quest:${a}`, 2);
		sim.counter(A, `quest:${b}`, 3);
		sim.flushCounters(A);
		const steps = await stepsDuring(() => sim.flush());
		expect(timesOf(steps, "quest_inventory.bulkWrite")).toBe(1);
		expect(timesOf(steps, "quest_inventory.updateOne")).toBe(0);
		expect((await PlayerQuestModel.findById(a).lean())?.progress).toBe(2);
		expect((await PlayerQuestModel.findById(b).lean())?.progress).toBe(3);

		sim.counter(A, `quest:${a}`, 9);
		sim.counter(A, `quest:${b}`, 4);
		sim.flushCounters(A);
		await sim.flush({ duplicate: true });
		expect(await PlayerQuestModel.findById(a).lean()).toMatchObject({
			progress: 6,
			status: 1,
		});
		expect(await PlayerQuestModel.findById(b).lean()).toMatchObject({
			progress: 7,
			status: 0,
		});
		const after = await profileOf(A);
		expect((after?.gems ?? 0) - (before?.gems ?? 0)).toBe(100);
		expect(after?.stats?.questsCompleted).toBe(1);
	});

	test("concurrent delivery of the completing batch rewards once", async () => {
		const q = await quest({ points: 3, reward: 10 });
		const sim = await createSimServer(app);
		await joined(sim, A);
		await noDrop(A);
		const id = await hold(A, q);
		const before = await profileOf(A);
		sim.counter(A, `quest:${id}`, 3);
		sim.flushCounters(A);
		await sim.flush({ concurrent: 5 });
		await sim.drain();
		const after = await profileOf(A);
		// HARD quest: 200 gems.
		expect((after?.gems ?? 0) - (before?.gems ?? 0)).toBe(200);
		expect(after?.stats?.questsCompleted).toBe(1);
		const lines = await LedgerEntryModel.countDocuments({
			currency: "gems",
			userId: after?.userId,
		});
		expect(lines).toBe(1);
	});

	test("lost response: the replay is a duplicate and does not re-apply progress", async () => {
		const q = await quest({ points: 100 });
		const sim = await createSimServer(app);
		await joined(sim, A);
		await noDrop(A);
		const id = await hold(A, q);
		sim.counter(A, `quest:${id}`, 7);
		sim.flushCounters(A);
		await sim.flush({ dropResponse: true });
		await sim.flush();
		expect((await PlayerQuestModel.findById(id).lean())?.progress).toBe(7);
	});

	test("gems auto-convert to credits (30 cents per gem) when the player opted in", async () => {
		const q = await quest({ points: 1, reward: 5 });
		const sim = await createSimServer(app);
		await joined(sim, A);
		await noDrop(A);
		await ProfileModel.updateOne(
			{ steamId: A },
			{ $set: { "gameSettings.autoConvert": true } }
		);
		const id = await hold(A, q);
		const before = await profileOf(A);
		sim.counter(A, `quest:${id}`, 1);
		sim.flushCounters(A);
		await sim.flush();
		const after = await profileOf(A);
		expect((after?.gems ?? 0) - (before?.gems ?? 0)).toBe(0);
		expect((after?.credits ?? 0) - (before?.credits ?? 0)).toBe(100 * 30);
	});

	test("count modules are clamped at 120/min (+burst); foreign and malformed keys are ignored", async () => {
		const q = await quest({ code: "kill", points: 100_000 });
		const sim = await createSimServer(app);
		// Allowances are cumulative per session (§9.3): A's started 60 s ago.
		const now = sim.now();
		sim.connect(A, undefined, now - 60);
		await joined(sim, B);
		await noDrop(A);
		await noDrop(B);
		const id = await hold(A, q);
		const foreign = await hold(B, q);
		sim.counter(A, `quest:${id}`, 10_000);
		sim.counter(A, `quest:${foreign}`, 5);
		sim.counter(A, "quest:not-an-id", 5);
		sim.flushCounters(A, { from: now - 60, to: now });
		await sim.flush();
		// 120/min × 1 min + 120 burst.
		expect((await PlayerQuestModel.findById(id).lean())?.progress).toBe(240);
		expect((await PlayerQuestModel.findById(foreign).lean())?.progress).toBe(0);
	});

	test("amount modules allow 50 000/min", async () => {
		const q = await quest({ code: "damage", points: 1_000_000 });
		const sim = await createSimServer(app);
		await joined(sim, A);
		await noDrop(A);
		const id = await hold(A, q);
		const now = sim.now();
		sim.counter(A, `quest:${id}`, 30_000);
		sim.flushCounters(A, { from: now - 15, to: now });
		await sim.flush();
		expect((await PlayerQuestModel.findById(id).lean())?.progress).toBe(30_000);
	});
});

/* ----------------------------- law catalogue ----------------------------- */

describe("law catalogue", () => {
	test("GET /law/modules lists modules with their class; bootstrap carries the law section", async () => {
		await LawModuleModel.create([
			{ code: "kill", description: "Kill players", legacyId: 1 },
			{ code: "damage", description: "Deal damage", legacyId: 2 },
		]);
		await missionDefs();
		const sim = await createSimServer(app);
		const res = await sim.request("GET", "/law/modules");
		expect(res.status).toBe(200);
		const body = LawModulesResponseSchema.parse(await res.json());
		expect(body.items.map((m) => [m.code, m.class])).toEqual([
			["damage", "amount"],
			["kill", "count"],
		]);
		const boot = await sim.request("GET", "/bootstrap");
		expect(boot.status).toBe(200);
		const json = (await boot.json()) as { sections: Record<string, unknown> };
		const law = LawServerSectionSchema.parse(json.sections.law);
		expect(law.modules).toBe(2);
		expect(law.missions).toBe(3);
		expect(law.rev).toBe(body.rev);
	});
});

// Daily contract slots (#1548): 5, or 8 while Titan+ runs. The limit only
// stops new drops, so contracts held when Titan+ ends stay and still pay once.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_quests-law?replicaSet=rs0 \
//      bun test src/services/game/quests-law/quest-slots
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	GameQuestDefModel,
	GameQuestStateModel,
	type mongoose,
	PlayerQuestModel,
	ProfileModel,
	QuestModel,
} from "@hype/db";
import { QUESTS, QuestsSectionSchema } from "@hype/game-contract";

import type { App } from "../../../app";
import { buildHub } from "../../progression/hub/hub";
import { PAUSED_GAMEMODE } from "../challenges-contracts/game-fit";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { questLimit } from "./quest-rows";

const A = "76561198000004321";
const DAY = 86_400_000;
const HOUR = 3_600_000;

let app: App;

beforeAll(async () => {
	app = await setupGameTests(["PlayerQuest", "Quest"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

type Oid = mongoose.Types.ObjectId;

let legacyCounter = 9800;

async function quest(): Promise<Oid> {
	legacyCounter += 1;
	const q = await QuestModel.create({
		description: `Quest ${legacyCounter}`,
		enabled: true,
		legacyId: legacyCounter,
		points: 10,
		reward: 5,
	});
	await GameQuestDefModel.create({
		code: "kill",
		questId: q._id,
		retired: false,
		type: "PvP",
	});
	return q._id as Oid;
}

const profileOf = (steamId: string) =>
	ProfileModel.findOne({ steamId }).lean<{
		gems?: number;
		stats?: { questsCompleted?: number };
		userId: Oid;
	}>();

const setPlus = (plusUntil: Date | null) =>
	ProfileModel.updateOne({ steamId: A }, { $set: { plusUntil } });

const plusOn = () => setPlus(new Date(Date.now() + 30 * DAY));
const plusOver = () => setPlus(new Date(Date.now() - 1000));

const heldCount = () =>
	PlayerQuestModel.countDocuments({ status: 0, steamId: A });

/** The 5-minute check, with the last drop `hours` ago. */
async function check(sim: SimServer, hours = 4) {
	const p = await profileOf(A);
	await GameQuestStateModel.updateOne(
		{ userId: p?.userId },
		{
			$set: { lastDropAt: new Date(Date.now() - hours * HOUR), steamId: A },
		},
		{ upsert: true }
	);
	sim.counter(A, "quest:drop", 1);
	sim.flushCounters(A);
	await sim.flush();
}

async function checks(sim: SimServer, times: number) {
	for (let i = 0; i < times; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: each check depends on the previous one
		await check(sim);
	}
}

/** The player on a server, holding exactly `count` contracts; more are in the pool. */
async function holding(count: number) {
	const pool = await Promise.all(Array.from({ length: 12 }, () => quest()));
	const sim = await createSimServer(app);
	sim.connect(A);
	await sim.flush();
	await PlayerQuestModel.deleteMany({ steamId: A });
	const p = await profileOf(A);
	const rows = await PlayerQuestModel.create(
		pool.slice(0, count).map((questId, i) => ({
			progress: 0,
			questId,
			receivedAt: new Date(Date.now() - (60 - i) * 60_000),
			status: 0,
			steamId: A,
			userId: p?.userId,
		}))
	);
	return { ids: rows.map((r) => String(r._id)), sim };
}

async function section(sim: SimServer) {
	const snap = await sim.snapshot(A, { sections: ["quests"] });
	expect(snap.status).toBe(200);
	const sections = snap.body?.sections as Record<string, unknown>;
	return QuestsSectionSchema.parse(sections.quests);
}

async function hub() {
	const p = await profileOf(A);
	const { contracts, quests } = await buildHub(String(p?.userId));
	return { held: contracts.filter((c) => c.kind === "quest").length, quests };
}

describe("daily contract slots (#1548)", () => {
	test("5 slots, 8 while Titan+ runs", () => {
		const now = new Date();
		expect(QUESTS.maxActive).toBe(5);
		expect(QUESTS.maxActivePlus).toBe(8);
		expect(questLimit(null, now)).toBe(5);
		expect(questLimit(undefined, now)).toBe(5);
		expect(questLimit(now, now)).toBe(5);
		expect(questLimit(new Date(now.getTime() + 1), now)).toBe(8);
	});

	test("without Titan+ the drops stop at 5", async () => {
		const { sim } = await holding(4);
		await checks(sim, 3);
		expect(await heldCount()).toBe(5);
		expect((await section(sim)).max).toBe(5);
		expect((await hub()).quests.max).toBe(5);
	});

	test("with Titan+ the drops stop at 8, still one every 3 hours", async () => {
		const { sim } = await holding(5);
		await plusOn();
		await check(sim, 1);
		expect(await heldCount()).toBe(5);
		await check(sim);
		expect(await heldCount()).toBe(6);
		await checks(sim, 4);
		expect(await heldCount()).toBe(8);
		const snapshot = await section(sim);
		expect(snapshot.max).toBe(8);
		expect(snapshot.items).toHaveLength(8);
		expect(await hub()).toEqual({
			held: 8,
			quests: { max: 8, nextDropAt: null },
		});
	});

	for (const count of [5, 6, 7, 8]) {
		test(`Titan+ ends with ${count} held: they stay and nothing drops`, async () => {
			const { ids, sim } = await holding(count);
			await plusOver();
			await checks(sim, 2);
			const snapshot = await section(sim);
			expect(snapshot.max).toBe(5);
			expect(snapshot.items.map((i) => i.id)).toEqual(ids);
			expect((await hub()).held).toBe(count);
		});
	}

	test("the 8th contract still pays once after Titan+ ended, then a slot under 5 fills", async () => {
		const { ids, sim } = await holding(8);
		await plusOver();
		const before = await profileOf(A);
		const last = ids.at(-1) ?? "";
		sim.counter(A, `quest:${last}`, 10);
		sim.flushCounters(A);
		await sim.flush({ concurrent: 4 });
		await sim.drain();
		sim.counter(A, `quest:${last}`, 10);
		sim.flushCounters(A);
		await sim.flush({ duplicate: true });
		expect((await PlayerQuestModel.findById(last).lean())?.status).toBe(1);
		const after = await profileOf(A);
		expect((after?.gems ?? 0) - (before?.gems ?? 0)).toBe(100);
		expect(after?.stats?.questsCompleted).toBe(1);

		await check(sim);
		expect(await heldCount()).toBe(7);
		await PlayerQuestModel.updateMany(
			{ _id: { $in: ids.slice(0, 3) } },
			{ $set: { status: 1 } }
		);
		await check(sim);
		expect(await heldCount()).toBe(5);
	});
});

describe("a daily contract whose rule is on hold (#776)", () => {
	const onHold = { gamemodes: { any: [PAUSED_GAMEMODE] }, v: 1 };
	const setRule = (filter: unknown, ids: readonly unknown[]) =>
		QuestModel.updateMany({ _id: { $in: ids } }, { $set: { filter } });
	const questOf = async (id: string | undefined) =>
		(await PlayerQuestModel.findById(id).lean())?.questId;

	test("takes no slot, is not shown, and goes on when the rule is back", async () => {
		const { ids, sim } = await holding(5);
		const [held, ...others] = ids;
		await PlayerQuestModel.updateOne({ _id: held }, { $set: { progress: 3 } });
		const questId = await questOf(held);
		await setRule(onHold, [questId]);
		expect((await section(sim)).items.map((i) => i.id)).toEqual(others);
		expect((await hub()).held).toBe(4);

		await checks(sim, 2);
		const shown = (await section(sim)).items.map((i) => i.id);
		expect(shown).toHaveLength(5);
		expect(shown).not.toContain(held);
		expect(await PlayerQuestModel.findById(held).lean()).toMatchObject({
			progress: 3,
			status: 0,
		});

		await setRule(null, [questId]);
		const back = (await section(sim)).items.find((i) => i.id === held);
		expect(back?.progress).toBe(3);
	});

	test("is never handed out", async () => {
		const { ids, sim } = await holding(3);
		const have = await Promise.all(ids.map(questOf));
		const rest = await QuestModel.find({ _id: { $nin: have } }).lean();
		await setRule(
			onHold,
			rest.map((q) => q._id)
		);
		await checks(sim, 2);
		expect(await heldCount()).toBe(3);
	});
});

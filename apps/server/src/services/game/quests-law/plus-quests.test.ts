// Daily contracts only for Titan+ members (#370): members get them next to the
// normal ones and are paid more, once. Without Titan+ they do not drop, count
// or pay; the ones held from before wait with their progress.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_quests-law?replicaSet=rs0 \
//      bun test src/services/game/quests-law/plus-quests
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	GameQuestDefModel,
	GameQuestStateModel,
	mongoose,
	PlayerQuestModel,
	ProfileModel,
	QuestModel,
} from "@hype/db";
import {
	LawFilterSchema,
	QUESTS,
	QuestsSectionSchema,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { buildHub } from "../../progression/hub/hub";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import type { BattlepassStatus } from "./battlepass";
import { legacyQuestRule } from "./legacy-quest-rules";
import {
	fillPlusRulesOnce,
	fixPlusBossOnce,
	PLUS_BOSS_ID,
	PLUS_BOSS_QUEST_ID,
	PLUS_DAILIES,
	PLUS_DAILIES_ID,
	PLUS_RULES_ID,
	seedPlusDailiesOnce,
} from "./plus-dailies";
import { questReward } from "./quest-rows";

const A = "76561198000004321";
const DAY = 86_400_000;
const HOUR = 3_600_000;
const GOAL = 10;

let app: App;

beforeAll(async () => {
	app = await setupGameTests(["PlayerQuest", "Quest"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await mongoose.connection
		.collection<{ _id: string }>("data_migrations")
		.deleteMany({
			_id: { $in: [PLUS_BOSS_ID, PLUS_DAILIES_ID, PLUS_RULES_ID] },
		});
});

type Oid = mongoose.Types.ObjectId;

async function quest(plusOnly: boolean): Promise<Oid> {
	const q = await QuestModel.create({
		description: "Eliminate Opponents",
		enabled: true,
		plusOnly,
		points: GOAL,
		reward: 5,
	});
	await GameQuestDefModel.create({ code: "kill", questId: q._id });
	return q._id as Oid;
}

const quests = (length: number, plusOnly: boolean) =>
	Promise.all(Array.from({ length }, () => quest(plusOnly)));

const profileOf = () =>
	ProfileModel.findOne({ steamId: A }).lean<{
		gems?: number;
		stats?: { questsCompleted?: number };
		userId: Oid;
	}>();

const setPlus = (days: number) =>
	ProfileModel.updateOne(
		{ steamId: A },
		{ $set: { plusUntil: new Date(Date.now() + days * DAY) } }
	);

/** On a server with no contract, and no drop until `check`. */
async function joined(): Promise<SimServer> {
	const sim = await createSimServer(app);
	sim.connect(A);
	await sim.flush();
	await PlayerQuestModel.deleteMany({ steamId: A });
	await lastDrop(0);
	return sim;
}

const lastDrop = async (hours: number) =>
	GameQuestStateModel.updateOne(
		{ userId: (await profileOf())?.userId },
		{ $set: { lastDropAt: new Date(Date.now() - hours * HOUR), steamId: A } },
		{ upsert: true }
	);

async function count(sim: SimServer, key: string, delta: number) {
	sim.counter(A, key, delta);
	sim.flushCounters(A);
	await sim.flush();
}

/** The 5-minute check, when a drop is due, `times` times. */
async function drops(sim: SimServer, times: number) {
	for (let i = 0; i < times; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: each check depends on the previous one
		await lastDrop(4);
		await count(sim, "quest:drop", 1);
	}
}

/** How many the player holds: normal ones, and ones for members. */
async function heldKinds() {
	const rows = await PlayerQuestModel.find({ status: 0, steamId: A }).lean();
	const plus = await QuestModel.countDocuments({
		_id: { $in: rows.map((r) => r.questId) },
		plusOnly: true,
	});
	return { normal: rows.length - plus, plus };
}

async function hold(questId: Oid, progress = 0): Promise<string> {
	const row = await PlayerQuestModel.create({
		progress,
		questId,
		receivedAt: new Date(Date.now() - 60_000),
		status: 0,
		steamId: A,
		userId: (await profileOf())?.userId,
	});
	return String(row._id);
}

const rowOf = (id: string) => PlayerQuestModel.findById(id).lean();

async function inGame(sim: SimServer) {
	const snap = await sim.snapshot(A, { sections: ["quests"] });
	const sections = snap.body?.sections as Record<string, unknown>;
	return QuestsSectionSchema.parse(sections.quests).items;
}

const lockedCards = async () =>
	(await buildHub(String((await profileOf())?.userId))).contracts.filter(
		(c) => c.plusOnly
	);

describe("getting them", () => {
	test("a member gets one with each normal one, 3 of them and 5 normal ones", async () => {
		await Promise.all([quests(10, false), quests(6, true)]);
		const sim = await joined();
		await setPlus(30);
		await drops(sim, 1);
		expect(await heldKinds()).toEqual({ normal: 1, plus: 1 });
		await drops(sim, 7);
		expect(await heldKinds()).toEqual({
			normal: QUESTS.maxActive,
			plus: QUESTS.plus.maxHeld,
		});
		const items = await inGame(sim);
		expect(items).toHaveLength(QUESTS.maxActivePlus);
		// The Titan+ ones come last and say what they are.
		expect(items.map((q) => q.description.startsWith("Titan+: "))).toEqual([
			false,
			false,
			false,
			false,
			false,
			true,
			true,
			true,
		]);
		expect(await lockedCards()).toEqual([]);
	});

	test("a player without Titan+ gets none and sees them locked", async () => {
		await Promise.all([quests(3, false), quests(2, true)]);
		const sim = await joined();
		await drops(sim, 5);
		expect(await heldKinds()).toEqual({ normal: 3, plus: 0 });
		const cards = await lockedCards();
		expect(cards).toHaveLength(2);
		expect(cards[0]).toMatchObject({
			lockedReason: "Only for Titan+ members",
			rewards: [
				{ amount: 3000, kind: "xp" },
				{ amount: 150, kind: "gems" },
			],
			status: "locked",
		});
		// A visitor sees the same.
		const visitor = await buildHub(null);
		expect(visitor.contracts.filter((c) => c.plusOnly)).toHaveLength(2);
	});
});

describe("counting and pay", () => {
	test("without Titan+ one does not count and is not paid", async () => {
		const sim = await joined();
		const id = await hold(await quest(true), 4);
		const before = await profileOf();
		expect(await inGame(sim)).toEqual([]);
		await count(sim, `quest:${id}`, GOAL);
		await count(sim, "quest:drop", 1);
		expect(await rowOf(id)).toMatchObject({ progress: 4, status: 0 });
		const after = await profileOf();
		expect(after?.gems ?? 0).toBe(before?.gems ?? 0);
		expect(after?.stats?.questsCompleted ?? 0).toBe(0);
	});

	test("a member's pauses when Titan+ ends, goes on after, and pays once", async () => {
		const sim = await joined();
		await setPlus(30);
		const id = await hold(await quest(true));
		await count(sim, `quest:${id}`, 4);
		expect((await rowOf(id))?.progress).toBe(4);

		await setPlus(-1);
		await count(sim, `quest:${id}`, GOAL);
		expect(await rowOf(id)).toMatchObject({ progress: 4, status: 0 });
		expect((await lockedCards()).map((c) => [c.id, c.lockedReason])).toEqual([
			[id, "Paused at 4 of 10. It goes on when you have Titan+ again."],
		]);

		await setPlus(30);
		expect((await inGame(sim)).map((q) => [q.id, q.progress])).toEqual([
			[id, 4],
		]);
		const before = await profileOf();
		sim.counter(A, `quest:${id}`, GOAL);
		sim.flushCounters(A);
		await sim.flush({ concurrent: 4 });
		await sim.drain();
		expect((await rowOf(id))?.status).toBe(1);
		const paid = await profileOf();
		expect(paid?.gems ?? 0).toBeGreaterThan(before?.gems ?? 0);

		sim.counter(A, `quest:${id}`, GOAL);
		sim.flushCounters(A);
		await sim.flush({ duplicate: true });
		await count(sim, "quest:drop", 1);
		const after = await profileOf();
		expect(after?.gems).toBe(paid?.gems);
		expect(after?.stats?.questsCompleted).toBe(1);
	});

	test("one that was finished with Titan+ still pays after it ended", async () => {
		const sim = await joined();
		await setPlus(-1);
		const id = await hold(await quest(true), GOAL);
		const before = await profileOf();
		await count(sim, "quest:drop", 1);
		await count(sim, "quest:drop", 1);
		expect((await rowOf(id))?.status).toBe(1);
		expect(((await profileOf())?.gems ?? 0) - (before?.gems ?? 0)).toBe(150);
	});

	test("a paused one takes no slot", async () => {
		await quests(6, false);
		const sim = await joined();
		await hold(await quest(true), 4);
		await drops(sim, 6);
		expect(await heldKinds()).toEqual({ normal: QUESTS.maxActive, plus: 1 });
	});
});

test("the reward is 1.5 times that of the normal one, rounded up", () => {
	const none: BattlepassStatus = { campaign: null, level: 0, xp: 0 };
	const open: BattlepassStatus = {
		campaign: {
			_id: new mongoose.Types.ObjectId(),
			endsAt: new Date(0),
			maxLevel: 10,
			name: "",
			slug: "",
			startsAt: new Date(0),
		},
		level: 0,
		xp: 0,
	};
	const pay = { battlepassXp: 3, gems: 7, xp: 100 };
	expect([
		questReward({ plusOnly: true, reward: 5 }, none),
		questReward({ plusOnly: true, reward: 10 }, none),
		questReward({ plusOnly: true, reward: 5 }, open),
		questReward({ pay, plusOnly: true, reward: 5 }, open),
		questReward({ plusOnly: false, reward: 5 }, none),
	]).toEqual([
		{ battlepassXp: 0, gems: 150, xp: 3000 },
		{ battlepassXp: 0, gems: 300, xp: 6000 },
		{ battlepassXp: 8, gems: 0, xp: 375 },
		{ battlepassXp: 5, gems: 11, xp: 150 },
		{ battlepassXp: 0, gems: 100, xp: 2000 },
	]);
});

test("the first ones are added once; what staff change stays", async () => {
	expect(await seedPlusDailiesOnce()).toEqual({ changed: PLUS_DAILIES.length });
	const _id = new mongoose.Types.ObjectId(PLUS_DAILIES[0].id);
	expect(await QuestModel.countDocuments({ plusOnly: true })).toBe(
		PLUS_DAILIES.length
	);
	await QuestModel.updateOne({ _id }, { $set: { enabled: false } });
	expect(await seedPlusDailiesOnce()).toBeNull();
	expect((await QuestModel.findById(_id).lean())?.enabled).toBe(false);

	const sim = await joined();
	await setPlus(30);
	await drops(sim, 1);
	expect(await heldKinds()).toEqual({ normal: 0, plus: 1 });
});

describe("each has a rule the game can count (#1881)", () => {
	const [first, second] = PLUS_DAILIES;
	const oid = (id: string) => new mongoose.Types.ObjectId(id);
	const ruleOf = async (id: string) =>
		(await QuestModel.findById(oid(id)).lean())?.filter;
	const healing = async (filter: unknown) => {
		const _id = await quest(false);
		await QuestModel.updateOne(
			{ _id },
			{ $set: { description: "Heal Teammates", filter } }
		);
		await GameQuestDefModel.updateOne(
			{ questId: _id },
			{ $set: { code: "heal" } }
		);
		return _id;
	};

	test("the ones added are read in full", async () => {
		await seedPlusDailiesOnce();
		const rows = await QuestModel.find({ plusOnly: true }).lean();
		const read = rows.filter(
			(r) => LawFilterSchema.safeParse(r.filter).success
		);
		expect(read).toHaveLength(PLUS_DAILIES.length);
	});

	test("the ones without a rule get theirs once; a rule of staff stays", async () => {
		await seedPlusDailiesOnce();
		await QuestModel.updateMany({ plusOnly: true }, { $set: { filter: null } });
		const staff = { self: { classes: ["scout"] }, v: 1 };
		await QuestModel.updateOne(
			{ _id: oid(first.id) },
			{ $set: { filter: staff } }
		);
		expect(await fillPlusRulesOnce()).toEqual({
			changed: PLUS_DAILIES.length - 1,
		});
		expect(await ruleOf(first.id)).toEqual(staff);
		expect(await ruleOf(second.id)).toEqual(second.filter);
		expect(await fillPlusRulesOnce()).toBeNull();
	});

	test("in game, no rule counts everything and an unreadable one nothing", async () => {
		const none = await healing(null);
		const broken = await healing({ nonsense: true });
		const sim = await joined();
		const ids = [await hold(none), await hold(broken)];
		const items = await inGame(sim);
		const rules = ids.map((id) => items.find((i) => i.id === id)?.filter);
		expect(rules).toEqual([{ v: 1 }, null]);
	});
});

describe("the one for boss damage counts damage to the boss player (#3676)", () => {
	const questId = new mongoose.Types.ObjectId(PLUS_BOSS_QUEST_ID);
	const codeOf = async () =>
		(await GameQuestDefModel.findOne({ questId }).lean())?.code;
	/** As it was stored before the fix. */
	const storedBefore = async () => {
		await seedPlusDailiesOnce();
		await GameQuestDefModel.updateOne(
			{ questId },
			{ $set: { code: "boss_damage" } }
		);
	};

	test("a new one counts the same as the normal contract", async () => {
		await seedPlusDailiesOnce();
		// 138: the normal "Deal Damage to Bosses".
		expect(legacyQuestRule(138)?.code).toBe("damage");
		expect(await codeOf()).toBe("damage");
		expect(await fixPlusBossOnce()).toEqual({ changed: 0 });
	});

	test("the stored one is corrected once, also for who holds it", async () => {
		await storedBefore();
		const sim = await joined();
		await setPlus(30);
		const id = await hold(questId);
		const codeInGame = async () =>
			(await inGame(sim)).find((i) => i.id === id)?.code;
		expect(await codeInGame()).toBe("boss_damage");
		expect(await fixPlusBossOnce()).toEqual({ changed: 1 });
		expect(await codeOf()).toBe("damage");
		expect(await codeInGame()).toBe("damage");
		expect(await fixPlusBossOnce()).toBeNull();
	});

	test("one that staff made for bosses without a player stays", async () => {
		await storedBefore();
		await QuestModel.updateOne(
			{ _id: questId },
			{ $set: { filter: { v: 1 } } }
		);
		expect(await fixPlusBossOnce()).toEqual({ changed: 0 });
		expect(await codeOf()).toBe("boss_damage");
	});
});

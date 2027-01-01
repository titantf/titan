// Group contracts (titantf/titan#196): points of all members on one shared
// counter, exactly one payout, the minimum part, team and party counters, the
// daily reset, and what the game reads.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_group-quests?replicaSet=rs0 \
//      bun test src/services/game/quests-law/group-quests.test.ts
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
	GameGroupQuestDeltaModel,
	GameGroupQuestPartModel,
	GameGroupQuestPayoutModel,
	GameGroupQuestRunModel,
	GamePlayerPushModel,
	LedgerEntryModel,
	mongoose,
	PartyModel,
	PlayerQuestModel,
	QuestModel,
	UserModel,
} from "@hype/db";
import {
	GroupQuestsSectionSchema,
	type GroupScope,
	groupDay,
	groupDayEnd,
	groupMinPart,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { partyRun, serverRun, teamRun } from "./group-defs";
import { foldRun, sweepGroupQuests } from "./group-fold";
import { payRun } from "./group-pay";
import { loadGroupQuestsServerSection } from "./group-section";
import { GROUP_SEED, seedGroupQuestsOnce } from "./group-seed";
import {
	joined,
	noDrop,
	type Oid,
	profileOf,
	quest,
} from "./quests-law.fixtures";

const A = "76561198000004321";
const B = "76561198000000001";
const C = "76561198000000002";
const DAY = 86_400_000;
/** What a normal contract pays without a battle pass. */
const GEMS = 100;

let app: App;

beforeAll(async () => {
	app = await setupGameTests([
		"BattlepassProgress",
		"BattlepassReward",
		"Campaign",
		"GameGroupQuestDelta",
		"GameGroupQuestPart",
		"GameGroupQuestPayout",
		"GameGroupQuestRun",
		"LawModule",
		"Notification",
		"Party",
		"PlayerQuest",
		"Quest",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

async function groupQuest(
	scope: GroupScope,
	points: number,
	fields: { code?: string; filter?: unknown } = {}
): Promise<Oid> {
	const id = await quest({ ...fields, points });
	await QuestModel.updateOne({ _id: id }, { $set: { scope } });
	return id;
}

/** A server with these players on it, none of them due for a new contract. */
async function serverWith(...steamIds: string[]): Promise<SimServer> {
	const sim = await createSimServer(app);
	await joined(sim, ...steamIds);
	await Promise.all(steamIds.map(noDrop));
	return sim;
}

/** Points of one player, sent and answered. */
async function add(sim: SimServer, steamId: string, key: string, n: number) {
	sim.counter(steamId, `groupquest:${key}`, n);
	sim.flushCounters(steamId);
	return await sim.flush();
}

const gemsOf = async (steamId: string) => (await profileOf(steamId))?.gems ?? 0;

const partOf = (steamId: string, runKey: string) =>
	GameGroupQuestPartModel.findOne({ runKey, steamId }).lean();

const runAt = (key: string) => GameGroupQuestRunModel.findOne({ key }).lean();

async function sectionOf(sim: SimServer, steamId: string) {
	const snap = await sim.snapshot(steamId, { sections: ["groupQuests"] });
	expect(snap.status).toBe(200);
	const sections = snap.body?.sections as Record<string, unknown>;
	return GroupQuestsSectionSchema.parse(sections.groupQuests);
}

describe("server contracts", () => {
	test("points of all players add up and each contributor is paid once", async () => {
		const id = await groupQuest("server", 10);
		const sim = await serverWith(A, B);
		const { key } = serverRun(id, sim.serverId, new Date());
		const before = { a: await gemsOf(A), b: await gemsOf(B) };

		await add(sim, A, String(id), 6);
		expect(await runAt(key)).toMatchObject({ progress: 6, status: "active" });
		expect(await gemsOf(A)).toBe(before.a);

		await add(sim, B, String(id), 4);
		expect(await runAt(key)).toMatchObject({
			progress: 10,
			status: "complete",
		});
		expect((await gemsOf(A)) - before.a).toBe(GEMS);
		expect((await gemsOf(B)) - before.b).toBe(GEMS);

		// The job and a second payout find nothing left to pay.
		await sweepGroupQuests();
		await payRun(key, new Date(Date.now() + DAY));
		expect((await gemsOf(A)) - before.a).toBe(GEMS);
		expect(await GameGroupQuestPayoutModel.countDocuments()).toBe(2);
		expect(await GameGroupQuestDeltaModel.countDocuments()).toBe(0);
	});

	test("the same batch again counts once and pays once", async () => {
		const id = await groupQuest("server", 10);
		const sim = await serverWith(A);
		const { key } = serverRun(id, sim.serverId, new Date());

		sim.counter(A, `groupquest:${id}`, 4);
		sim.flushCounters(A);
		await sim.flush({ dropResponse: true });
		await sim.flush({ duplicate: true });
		expect((await runAt(key))?.progress).toBe(4);
		expect((await partOf(A, key))?.points).toBe(4);

		const before = await gemsOf(A);
		sim.counter(A, `groupquest:${id}`, 6);
		sim.flushCounters(A);
		await sim.flush({ concurrent: 5 });
		await sim.drain();
		await sweepGroupQuests();
		expect((await runAt(key))?.progress).toBe(10);
		expect((await gemsOf(A)) - before).toBe(GEMS);
		const user = await profileOf(A);
		expect(
			await LedgerEntryModel.countDocuments({
				currency: "gems",
				userId: user?.userId,
			})
		).toBe(1);
	});

	test("each server fills its own; the second one pays nobody twice a day", async () => {
		const id = await groupQuest("server", 10);
		const first = await serverWith(A);
		const second = await serverWith(B);
		const now = new Date();
		const keys = {
			first: serverRun(id, first.serverId, now).key,
			second: serverRun(id, second.serverId, now).key,
		};
		const before = await gemsOf(A);

		await add(first, A, String(id), 10);
		await add(second, B, String(id), 5);
		expect((await runAt(keys.first))?.status).toBe("complete");
		expect((await runAt(keys.second))?.progress).toBe(5);
		expect((await gemsOf(A)) - before).toBe(GEMS);

		first.disconnect(A);
		await first.flush();
		await joined(second, A);
		await add(second, A, String(id), 5);
		expect((await runAt(keys.second))?.status).toBe("complete");
		expect((await partOf(A, keys.second))?.outcome).toBe("already");
		expect((await partOf(B, keys.second))?.outcome).toBe("paid");
		expect((await gemsOf(A)) - before).toBe(GEMS);
	});

	test("points added up after midnight are paid for the day they were made", async () => {
		const id = await groupQuest("server", 10);
		const [first, second] = [await serverWith(A), await serverWith(B)];
		const now = new Date();
		const yesterday = new Date(now.getTime() - DAY);
		const user = await profileOf(A);
		/** A fills the server's run of yesterday, but it is added up today. */
		const fillLate = async (sim: SimServer) => {
			const run = serverRun(id, sim.serverId, yesterday);
			await GameGroupQuestDeltaModel.create({
				delta: 10,
				endsAt: run.endsAt,
				runKey: run.key,
			});
			await GameGroupQuestPartModel.create({
				endsAt: run.endsAt,
				outcome: null,
				points: 10,
				questId: id,
				runKey: run.key,
				settledAt: null,
				steamId: A,
				userId: user?.userId,
			});
			await foldRun(run.key, now);
			await payRun(run.key, now);
			return (await partOf(A, run.key))?.outcome;
		};
		const before = await gemsOf(A);
		expect(await fillLate(first)).toBe("paid");
		// The game marks only today's contract as paid (#6497).
		const push = await GamePlayerPushModel.findOne({ steamId: A }).lean();
		expect(push?.notice?.data).toMatchObject({ day: groupDay(yesterday) });
		// Another server's run of the same day pays the same player nothing.
		expect(await fillLate(second)).toBe("already");
		expect((await gemsOf(A)) - before).toBe(GEMS);

		// Today's contract is still open for them.
		expect((await sectionOf(first, A)).items[0]?.paid).toBe(false);
		await add(first, A, String(id), 10);
		expect((await gemsOf(A)) - before).toBe(2 * GEMS);
	});

	test("a part under the minimum, or of a banned player, is not paid", async () => {
		const id = await groupQuest("server", 100);
		expect(groupMinPart("server", 100)).toBe(2);
		const sim = await serverWith(A, B, C);
		const { key } = serverRun(id, sim.serverId, new Date());
		const before = { a: await gemsOf(A), b: await gemsOf(B) };

		await add(sim, A, String(id), 50);
		await UserModel.updateOne({ steamId: A }, { $set: { banned: true } });
		await add(sim, B, String(id), 1);
		await add(sim, C, String(id), 49);
		expect((await runAt(key))?.status).toBe("complete");
		expect((await partOf(A, key))?.outcome).toBe("banned");
		expect((await partOf(C, key))?.outcome).toBe("paid");
		// Points on their way may still lift the small part over the minimum.
		expect((await partOf(B, key))?.outcome).toBeNull();

		await payRun(key, new Date(Date.now() + DAY));
		expect((await partOf(B, key))?.outcome).toBe("below");
		expect((await runAt(key))?.settledAt).toBeInstanceOf(Date);
		expect(await gemsOf(A)).toBe(before.a);
		expect(await gemsOf(B)).toBe(before.b);
	});

	test("points earned in time count when they arrive late (#4068)", async () => {
		const id = await groupQuest("server", 100);
		const sim = await createSimServer(app);
		// Every event is sent half a minute after it happened.
		sim.clockOffset = -30;
		await joined(sim, A, B);
		await Promise.all([A, B].map(noDrop));
		const ago = (seconds: number) => new Date(Date.now() - seconds * 1000);
		const { key } = serverRun(id, sim.serverId, ago(30));
		const fullSince = (seconds: number) =>
			GameGroupQuestRunModel.updateOne(
				{ key },
				{ $set: { completedAt: ago(seconds) } }
			);
		await add(sim, A, String(id), 1);
		await add(sim, B, String(id), 50);
		await add(sim, B, String(id), 49);
		await payRun(key, new Date(Date.now() + DAY));
		expect((await partOf(A, key))?.outcome).toBe("below");

		const before = await gemsOf(A);
		await fullSince(70);
		await add(sim, A, String(id), 1);
		expect(await partOf(A, key)).toMatchObject({ outcome: "paid", points: 2 });
		expect((await gemsOf(A)) - before).toBe(GEMS);
		// Open again until the job finds nothing left to pay.
		expect((await runAt(key))?.settledAt).toBeNull();
		await payRun(key, new Date(Date.now() + DAY));
		expect((await runAt(key))?.settledAt).toBeInstanceOf(Date);

		// Earned more than a minute after it was full.
		await fullSince(100);
		await add(sim, A, String(id), 1);
		expect((await partOf(A, key))?.points).toBe(2);
		expect((await gemsOf(A)) - before).toBe(GEMS);
	});

	test("who left before the end is paid as well", async () => {
		const id = await groupQuest("server", 10);
		const sim = await serverWith(A, B);
		const before = await gemsOf(A);
		await add(sim, A, String(id), 5);
		sim.disconnect(A);
		sim.mapChange("pl_badwater");
		await sim.flush();
		await add(sim, B, String(id), 5);
		expect((await gemsOf(A)) - before).toBe(GEMS);
	});

	test("an idle server and an unknown contract count nothing", async () => {
		const id = await groupQuest("server", 10);
		const sim = await createSimServer(app, { tags: ["idle"] });
		await joined(sim, A);
		await add(sim, A, String(id), 5);
		await add(sim, A, String(new mongoose.Types.ObjectId()), 5);
		expect(await GameGroupQuestPartModel.countDocuments()).toBe(0);
		expect(await GameGroupQuestRunModel.countDocuments()).toBe(0);
	});
});

describe("team contracts", () => {
	test("RED and BLU have a counter each, and a team is needed", async () => {
		const id = await groupQuest("team", 10);
		const sim = await serverWith(A, B);
		const now = new Date();
		const red = teamRun(id, sim.serverId, "red", now).key;
		const blue = teamRun(id, sim.serverId, "blue", now).key;
		const before = { a: await gemsOf(A), b: await gemsOf(B) };

		await add(sim, A, `${id}:red`, 3);
		await add(sim, A, String(id), 3);
		await add(sim, A, `${id}:green`, 3);
		// A changes team: what was done for RED stays with RED.
		await add(sim, A, `${id}:blue`, 4);
		await add(sim, B, `${id}:red`, 7);

		expect(await runAt(red)).toMatchObject({
			progress: 10,
			status: "complete",
		});
		expect(await runAt(blue)).toMatchObject({ progress: 4, status: "active" });
		expect((await gemsOf(A)) - before.a).toBe(GEMS);
		expect((await gemsOf(B)) - before.b).toBe(GEMS);

		const { items } = await sectionOf(sim, A);
		expect(items[0]).toMatchObject({ mineBlue: 4, mineRed: 3, paid: true });
	});
});

describe("party contracts", () => {
	test("two members fill one, also from two servers", async () => {
		const id = await groupQuest("party", 10);
		const first = await serverWith(A);
		const second = await serverWith(B);
		const [leader, friend] = [await profileOf(A), await profileOf(B)];
		const now = new Date();
		const member = (steamId: string, userId: unknown) => ({
			joinedAt: now,
			seenAt: now,
			steamId,
			userId,
		});
		const party = await PartyModel.create({
			code: "ABCDEFGH",
			createdAt: now,
			expiresAt: new Date(now.getTime() + DAY),
			leaderId: leader?.userId,
			leaderSteamId: A,
			members: [member(A, leader?.userId)],
		});
		const day = groupDay(now);
		const { key } = partyRun(id, {
			day,
			endsAt: groupDayEnd(day),
			id: party._id,
		});

		// B is not in the party yet.
		await add(second, B, String(id), 5);
		expect(await GameGroupQuestPartModel.countDocuments()).toBe(0);

		await PartyModel.updateOne(
			{ _id: party._id },
			{ $push: { members: member(B, friend?.userId) } }
		);
		const before = { a: await gemsOf(A), b: await gemsOf(B) };
		await add(first, A, String(id), 5);
		await add(second, B, String(id), 5);
		expect(await runAt(key)).toMatchObject({
			progress: 10,
			status: "complete",
		});
		expect((await gemsOf(A)) - before.a).toBe(GEMS);
		expect((await gemsOf(B)) - before.b).toBe(GEMS);

		const section = await sectionOf(second, B);
		expect(section.items[0]).toMatchObject({ mine: 5, paid: true, party: 10 });
		expect(section.partyEndsAt).toBeGreaterThan(second.now());
	});
});

describe("what the game reads", () => {
	test("points above the pace make the game read the player's part again", async () => {
		const id = await groupQuest("server", 10_000);
		const sim = await serverWith(A);
		const all = await add(sim, A, String(id), 5);
		expect(all.responses[0]?.body?.revs[A]?.groupQuests).toBeUndefined();

		// Kills count at 120 a minute, so only a part of these does.
		const part = await add(sim, A, String(id), 9000);
		expect(part.responses[0]?.body?.revs[A]?.groupQuests).toBeDefined();
		expect((await sectionOf(sim, A)).items[0]?.mine).toBeLessThan(1000);
	});

	test("the server's counter is empty again on the next day", async () => {
		const id = await groupQuest("server", 100);
		const sim = await serverWith(A);
		await add(sim, A, String(id), 30);
		const now = new Date();
		const today = await loadGroupQuestsServerSection(sim.serverId, now);
		expect(today.items).toHaveLength(1);
		expect(today.items[0]).toMatchObject({
			goal: 100,
			id: String(id),
			minPart: 2,
			progress: 30,
			scope: "server",
		});
		const tomorrow = await loadGroupQuestsServerSection(
			sim.serverId,
			new Date(now.getTime() + DAY)
		);
		expect(tomorrow.day).toBe(today.day + 1);
		expect(tomorrow.items[0]?.progress).toBe(0);

		const mine = await sectionOf(sim, A);
		expect(mine.items[0]).toMatchObject({
			mine: 30,
			paid: false,
			reward: { battlepassXp: 0, gems: GEMS, xp: 2000 },
		});
	});

	test("a rule about one player's streak cannot be a group contract", async () => {
		await groupQuest("server", 10, {
			filter: { streak: { kind: "onelife", max: 1 } },
		});
		const sim = await createSimServer(app);
		const { items } = await loadGroupQuestsServerSection(sim.serverId);
		expect(items).toHaveLength(0);
	});
});

describe("daily contracts of one player", () => {
	test("a group contract never drops; one without a scope still does", async () => {
		await groupQuest("server", 10);
		await groupQuest("party", 10);
		const sim = await createSimServer(app);
		await joined(sim, A);
		expect(await PlayerQuestModel.countDocuments({ steamId: A })).toBe(0);

		// A row from before `scope`: the field is not there at all.
		const old = await quest();
		await QuestModel.collection.updateOne(
			{ _id: old },
			{ $unset: { scope: "" } }
		);
		await joined(sim, B);
		const held = await PlayerQuestModel.find({ steamId: B }).lean();
		expect(held.map((row) => String(row.questId))).toEqual([String(old)]);
	});
});

describe("first group contracts", () => {
	test("are added once, two of each scope, and stay removed", async () => {
		expect(await seedGroupQuestsOnce()).toEqual({ changed: GROUP_SEED.length });
		const sim = await createSimServer(app);
		const { items } = await loadGroupQuestsServerSection(sim.serverId);
		expect(items.map((item) => item.scope)).toEqual([
			"server",
			"server",
			"team",
			"team",
			"party",
			"party",
		]);

		const [first] = GROUP_SEED;
		await QuestModel.deleteOne({ _id: first?.id });
		expect(await seedGroupQuestsOnce()).toBeNull();
		expect(await QuestModel.countDocuments()).toBe(GROUP_SEED.length - 1);
	});
});

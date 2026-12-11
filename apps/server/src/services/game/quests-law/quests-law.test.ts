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
	BattlepassProgressModel,
	BattlepassRewardModel,
	CampaignModel,
	GameMissionDefModel,
	GameMissionRunModel,
	GameMissionTallyModel,
	GameQuestDefModel,
	GameQuestStateModel,
	InventoryItemModel,
	LawModuleModel,
	LedgerEntryModel,
	mongoose,
	PlayerQuestModel,
	ProfileModel,
	QuestModel,
	QuestReportModel,
	StoreItemModel,
} from "@hype/db";
import type { EventResult } from "@hype/game-contract";
import {
	BattlepassSectionSchema,
	BattlepassTrackSchema,
	LawModulesResponseSchema,
	LawServerSectionSchema,
	MissionPoolResponseSchema,
	QUESTS,
	QuestsSectionSchema,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { runEventTransaction } from "../core/tx";
import { clearGameDb, setupGameTests } from "../testing/setup";
import type { SimServer } from "../testing/sim";
import { createSimServer } from "../testing/sim";
import { missionMatches } from "./catalog";
import { rarityFor } from "./missions";

const A = "76561198000004321";
const B = "76561198000000001";
const PLAYERS = [
	A,
	B,
	"76561198000000002",
	"76561198000000003",
	"76561198000000004",
	"76561198000000005",
];

let app: App;

beforeAll(async () => {
	app = await setupGameTests([
		"BattlepassProgress",
		"BattlepassReward",
		"Campaign",
		"LawModule",
		"PlayerQuest",
		"Quest",
		"QuestReport",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

/* --------------------------------- helpers --------------------------------- */

type Oid = mongoose.Types.ObjectId;

let legacyCounter = 9000;

async function quest(
	fields: {
		code?: string;
		description?: string;
		enabled?: boolean;
		points?: number;
		retired?: boolean;
		reward?: number;
		type?: string;
	} = {}
): Promise<Oid> {
	legacyCounter += 1;
	const q = await QuestModel.create({
		description: fields.description ?? `Quest ${legacyCounter}`,
		enabled: fields.enabled ?? true,
		legacyId: legacyCounter,
		points: fields.points ?? 10,
		reward: fields.reward ?? 5,
	});
	await GameQuestDefModel.create({
		code: fields.code ?? "kill",
		questId: q._id,
		retired: fields.retired ?? false,
		type: fields.type ?? "PvP",
	});
	return q._id as Oid;
}

async function storeItem(fields: {
	function?: string;
	name: string;
	price?: number;
	quality?: string;
	type: string;
}) {
	legacyCounter += 1;
	return await StoreItemModel.create({
		function: "",
		legacyId: legacyCounter,
		price: 0,
		quality: "Rare",
		...fields,
	});
}

const profileOf = (steamId: string) =>
	ProfileModel.findOne({ steamId }).lean<{
		credits?: number;
		gems?: number;
		score?: number;
		stats?: { questsCompleted?: number };
		userId: Oid;
	}>();

async function joined(sim: SimServer, ...steamIds: string[]) {
	for (const id of steamIds) {
		sim.connect(id);
	}
	// More than 2 sessions need a heartbeat to corroborate presence (§5.4).
	if (steamIds.length > 2) {
		await sim.heartbeat();
	}
	await sim.flush();
}

/** `joined`, with the sessions started `seconds` ago (missions count heads at their start). */
async function joinedSince(
	sim: SimServer,
	seconds: number,
	...steamIds: string[]
) {
	const at = sim.now() - seconds;
	for (const id of steamIds) {
		sim.connect(id, undefined, at);
	}
	await sim.heartbeat();
	await sim.flush();
}

async function run(
	sim: SimServer,
	type: string,
	steamId: string | null,
	payload: Record<string, unknown>,
	options: { immediate?: boolean; occurredAt?: number } = {}
): Promise<EventResult | undefined> {
	const row = sim.emit(type, steamId, payload, options);
	const { results } = await sim.flush();
	return results.get(sim.eventId(row.seq));
}

async function questsSection(sim: SimServer, steamId: string) {
	const snap = await sim.snapshot(steamId, { sections: ["quests"] });
	expect(snap.status).toBe(200);
	const sections = snap.body?.sections as Record<string, unknown>;
	return QuestsSectionSchema.parse(sections.quests);
}

async function activeQuests(steamId: string) {
	return await PlayerQuestModel.find({ status: 0, steamId })
		.sort({ receivedAt: 1, _id: 1 })
		.lean();
}

/** Give a player an active quest directly (as the website import would). */
async function hold(steamId: string, questId: Oid, progress = 0) {
	const p = await profileOf(steamId);
	const pq = await PlayerQuestModel.create({
		progress,
		questId,
		receivedAt: new Date(Date.now() - 60_000),
		status: 0,
		steamId,
		userId: p?.userId,
	});
	return String(pq._id);
}

/** Mark the player's last drop as recent so no drop happens during a test. */
async function noDrop(steamId: string) {
	const p = await profileOf(steamId);
	await GameQuestStateModel.updateOne(
		{ userId: p?.userId },
		{ $set: { lastDropAt: new Date(), steamId } },
		{ upsert: true }
	);
}

async function campaign(maxLevel = 3, itemPerLevel = true) {
	const now = Date.now();
	const c = await CampaignModel.create({
		enabled: true,
		endsAt: new Date(now + 30 * 86_400_000),
		name: "Season 9",
		slug: "season-9",
		startsAt: new Date(now - 86_400_000),
	});
	const items: Oid[] = [];
	for (let level = 1; level <= maxLevel; level += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: fixture setup
		const item = await storeItem({
			name: `BP Item ${level}`,
			quality: "Unique",
			type: "Cosmetic",
		});
		items.push(item._id as Oid);
		if (itemPerLevel) {
			await BattlepassRewardModel.create({
				campaignId: c._id,
				itemId: item._id,
				level,
			});
		}
	}
	return { campaign: c, items };
}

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

/* -------------------------------- battle pass -------------------------------- */

describe("battle pass", () => {
	test("completion grants 250 XP + battle-pass XP; level-ups grant the level items once", async () => {
		const { items } = await campaign(3);
		const q1 = await quest({ points: 1, reward: 10 });
		const sim = await createSimServer(app);
		await joined(sim, A);
		await noDrop(A);
		const p = await profileOf(A);
		const c = await CampaignModel.findOne({ slug: "season-9" }).lean();
		await BattlepassProgressModel.create({
			campaignId: c?._id,
			level: 0,
			steamId: A,
			userId: p?.userId,
			xp: 95,
		});
		const id = await hold(A, q1);
		const preview = (await questsSection(sim, A)).items.find(
			(i) => i.id === id
		);
		expect(preview?.reward).toEqual({ battlepassXp: 10, gems: 0, xp: 250 });

		const before = await profileOf(A);
		sim.counter(A, `quest:${id}`, 1);
		sim.flushCounters(A);
		const flushed = await sim.flush({ concurrent: 3 });
		const notices = flushed.responses.flatMap((r) => r.body?.notices ?? []);
		expect(notices.some((n) => n.kind === "battlepass.levelUp")).toBe(true);
		expect(notices.some((n) => n.kind === "quests.completed")).toBe(true);

		const progress = await BattlepassProgressModel.findOne({
			userId: p?.userId,
		}).lean();
		expect(progress?.level).toBe(1);
		expect(progress?.xp).toBe(5);
		const owned = await InventoryItemModel.countDocuments({
			itemId: items[0],
			userId: p?.userId,
		});
		expect(owned).toBe(1);
		const after = await profileOf(A);
		expect((after?.gems ?? 0) - (before?.gems ?? 0)).toBe(0);

		const snap = await sim.snapshot(A, { sections: ["battlepass"] });
		const snapSections = (snap.body?.sections ?? {}) as Record<string, unknown>;
		const bp = BattlepassSectionSchema.parse(snapSections.battlepass);
		expect(bp).toEqual({
			campaign: {
				endsAt: Math.floor((c?.endsAt.getTime() ?? 0) / 1000),
				name: "Season 9",
				slug: "season-9",
			},
			level: 1,
			maxLevel: 3,
			xp: 5,
			xpPerLevel: 100,
		});
	});

	test("a maxed battle pass falls back to gems + XP", async () => {
		await campaign(1);
		const q = await quest({ points: 1, reward: 5 });
		const sim = await createSimServer(app);
		await joined(sim, A);
		await noDrop(A);
		const p = await profileOf(A);
		const c = await CampaignModel.findOne({ slug: "season-9" }).lean();
		await BattlepassProgressModel.create({
			campaignId: c?._id,
			level: 1,
			userId: p?.userId,
		});
		const id = await hold(A, q);
		const item = (await questsSection(sim, A)).items.find((i) => i.id === id);
		expect(item?.reward).toEqual({ battlepassXp: 0, gems: 100, xp: 2000 });
	});

	test("GET /battlepass/:campaign returns the reward track; unknown → 404", async () => {
		await campaign(2);
		const sim = await createSimServer(app);
		const res = await sim.request("GET", "/battlepass/current");
		expect(res.status).toBe(200);
		const track = BattlepassTrackSchema.parse(await res.json());
		expect(track.campaign.slug).toBe("season-9");
		expect(track.levels.map((l) => l.level)).toEqual([1, 2]);
		expect(track.maxLevel).toBe(2);
		const bySlug = await sim.request("GET", "/battlepass/season-9");
		expect(bySlug.status).toBe(200);
		expect((await sim.request("GET", "/battlepass/nope")).status).toBe(404);
		expect((await sim.request("GET", "/battlepass/..%2Fx")).status).toBe(400);
	});
});

/* ---------------------------------- events ---------------------------------- */

describe("quests.pin / quests.replace / quests.report", () => {
	test("pin toggles one active quest; foreign quests are NOT_FOUND", async () => {
		const q = await quest();
		const sim = await createSimServer(app);
		await joined(sim, A, B);
		await noDrop(A);
		const id = await hold(A, q);
		const foreign = await hold(B, q);
		const ok = await run(sim, "quests.pin", A, {
			pinned: true,
			playerQuestId: id,
		});
		expect(ok?.status).toBe("applied");
		expect((await PlayerQuestModel.findById(id).lean())?.pinned).toBe(true);
		const bad = await run(sim, "quests.pin", A, {
			pinned: true,
			playerQuestId: foreign,
		});
		expect(bad?.status).toBe("rejected");
		expect(bad?.code).toBe("NOT_FOUND");
		expect((await questsSection(sim, A)).items[0]?.pinned).toBe(true);
	});

	test("replace (same gamemode) swaps the quest, then enforces the 6 h cooldown; Quest Alter resets it", async () => {
		const q = await quest({ type: "PvP" });
		const same = await quest({ type: "PvP" });
		await quest({ type: "Co-Op" });
		await quest({ type: "Co-Op" });
		const sim = await createSimServer(app);
		await joined(sim, A);
		await noDrop(A);
		await PlayerQuestModel.deleteMany({ steamId: A });
		const id = await hold(A, q);

		const row = sim.emit(
			"quests.replace",
			A,
			{ mode: "same", playerQuestId: id },
			{ immediate: true }
		);
		const { responses } = await sim.flush({ concurrent: 3 });
		const results = responses.map((r) =>
			r.body?.results.find((x) => x.id === sim.eventId(row.seq))
		);
		const applied = results.find((r) => r?.status === "applied");
		expect(applied).toBeDefined();
		const result = applied?.result as {
			quest: { questId: string };
			replacedId: string;
		};
		expect(result.replacedId).toBe(id);
		expect(result.quest.questId).toBe(String(same));
		expect((await PlayerQuestModel.findById(id).lean())?.status).toBe(3);
		expect(await activeQuests(A)).toHaveLength(1);

		const [active] = await activeQuests(A);
		const cooled = await run(sim, "quests.replace", A, {
			mode: "different",
			playerQuestId: String(active?._id),
		});
		expect(cooled?.code).toBe("COOLDOWN");

		const p = await profileOf(A);
		const { alterQuest } = await import("./index");
		await runEventTransaction(async (session) => {
			const ctx = {
				session,
				touch: () => undefined,
			} as unknown as Parameters<typeof alterQuest>[0];
			await alterQuest(ctx, String(p?.userId));
		});
		const again = await run(sim, "quests.replace", A, {
			mode: "different",
			playerQuestId: String(active?._id),
		});
		expect(again?.status).toBe("applied");
		const [swapped] = await activeQuests(A);
		const def = await GameQuestDefModel.findOne({
			questId: swapped?.questId,
		}).lean();
		expect(def?.type).toBe("Co-Op");
		const section = await questsSection(sim, A);
		expect(section.replaceAvailableAt).toBeGreaterThan(sim.now());
	});

	test("replace with no candidate is NO_QUEST_AVAILABLE and keeps the quest", async () => {
		const q = await quest({ type: "PvP" });
		const sim = await createSimServer(app);
		await joined(sim, A);
		await noDrop(A);
		await PlayerQuestModel.deleteMany({ steamId: A });
		const id = await hold(A, q);
		const res = await run(sim, "quests.replace", A, {
			mode: "same",
			playerQuestId: id,
		});
		expect(res?.code).toBe("NO_QUEST_AVAILABLE");
		expect((await PlayerQuestModel.findById(id).lean())?.status).toBe(0);
	});

	test("report stores a cleaned QuestReport once", async () => {
		const q = await quest();
		const sim = await createSimServer(app);
		await joined(sim, A);
		const row = sim.emit("quests.report", A, {
			message: "  too <b>hard</b>  ",
			questId: String(q),
		});
		await sim.flush({ duplicate: true });
		expect(sim.outbox.find((r) => r.seq === row.seq)).toBeUndefined();
		const reports = await QuestReportModel.find({ steamId: A }).lean();
		expect(reports).toHaveLength(1);
		// Stored as plain text (rendered escaped by the website).
		expect(reports[0]?.description).toBe("too <b>hard</b>");
		const unknown = await run(sim, "quests.report", A, {
			message: "x",
			questId: String(new mongoose.Types.ObjectId()),
		});
		expect(unknown?.code).toBe("NOT_FOUND");
	});
});

/* --------------------------------- missions --------------------------------- */

async function missionDefs() {
	await GameMissionDefModel.create([
		{
			code: "kill",
			gamemode: "PvP",
			key: "kills",
			name: "Get kills",
			points: 50,
			score: 1,
		},
		{
			code: "capture",
			gamemode: "All",
			key: "caps",
			map: "pl_upward,pl_badwater",
			name: "Capture",
			points: 3,
			score: 5,
		},
		{
			code: "heal",
			enabled: false,
			gamemode: "All",
			key: "off",
			name: "Disabled",
			points: 1,
		},
		{
			code: "kill",
			gamemode: "Zombie",
			key: "zombies",
			name: "Zombie kills",
			points: 10,
		},
	]);
}

describe("missions", () => {
	test("missions.complete rewards each present winner once (duplicate + concurrent)", async () => {
		await missionDefs();
		await storeItem({ name: "Crate Key", type: "Consumable" });
		const sim = await createSimServer(app);
		await joinedSince(sim, 590, ...PLAYERS);
		const startedAt = sim.now() - 580;
		const payload = {
			missionKey: "m-1",
			mode: "single",
			objectives: ["kills", "caps"],
			startedAt,
			team: "red",
			winners: [A, B],
		};
		const before = await profileOf(A);
		const row = sim.emit("missions.complete", null, payload);
		const { responses } = await sim.flush({ concurrent: 3 });
		await sim.flush({ duplicate: true });
		const applied = responses
			.map((r) => r.body?.results.find((x) => x.id === sim.eventId(row.seq)))
			.filter((r) => r?.status === "applied");
		expect(applied).toHaveLength(1);
		const result = applied[0]?.result as {
			rewards: { itemName: string; steamId: string; xp: number }[];
		};
		expect(result.rewards.map((r) => r.steamId).sort()).toEqual([A, B].sort());
		expect(result.rewards[0]?.itemName).toBe("Crate Key");
		expect(await GameMissionRunModel.countDocuments()).toBe(1);
		const after = await profileOf(A);
		expect((after?.score ?? 0) - (before?.score ?? 0)).toBeGreaterThanOrEqual(
			3500
		);
		expect(
			await InventoryItemModel.countDocuments({ userId: after?.userId })
		).toBe(1);

		// A second mission inside 30 min is TOO_SOON.
		const soon = await run(sim, "missions.complete", null, {
			...payload,
			missionKey: "m-2",
		});
		expect(soon?.code).toBe("TOO_SOON");
	});

	test("unknown/disabled objectives, expired runs and too few players are rejected", async () => {
		await missionDefs();
		const sim = await createSimServer(app);
		await joinedSince(sim, 120, ...PLAYERS);
		const base = {
			missionKey: "m-x",
			mode: "single",
			objectives: ["kills"],
			startedAt: sim.now() - 60,
			team: "blue",
			winners: [A],
		};
		const disabled = await run(sim, "missions.complete", null, {
			...base,
			objectives: ["off"],
		});
		expect(disabled?.code).toBe("UNKNOWN_OBJECTIVE");
		const expired = await run(sim, "missions.complete", null, {
			...base,
			startedAt: sim.now() - 5000,
		});
		expect(expired?.code).toBe("EXPIRED");
		const scoring = await run(sim, "missions.complete", null, {
			...base,
			mode: "scoring",
			objectives: ["zombies"],
		});
		expect(scoring?.code).toBe("UNKNOWN_OBJECTIVE");

		const small = await createSimServer(app);
		await joined(small, A);
		const few = await run(small, "missions.complete", null, base);
		expect(few?.code).toBe("NOT_ENOUGH_PLAYERS");
		// The head-count is taken at the mission's START (legacy): players who
		// left before it completed still count.
		const left = await createSimServer(app);
		await joinedSince(left, 120, ...PLAYERS);
		left.disconnect(PLAYERS[0] as string);
		await left.flush();
		const stillCounted = await run(left, "missions.complete", null, {
			...base,
			missionKey: "m-left",
			winners: [B],
		});
		expect(stillCounted?.status).toBe("applied");
	});

	test("mission: counters tally per player; malformed keys are ignored", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A);
		sim.counter(A, "mission:m-5:red", 12);
		sim.counter(A, "mission:m-5:green", 3);
		sim.flushCounters(A);
		await sim.flush({ duplicate: true });
		const rows = await GameMissionTallyModel.find({ steamId: A }).lean();
		expect(rows).toHaveLength(1);
		expect(rows[0]?.points).toBe(12);
	});

	test("GET /missions/pool filters by category, server type and map", async () => {
		await missionDefs();
		const sim = await createSimServer(app);
		const res = await sim.request(
			"GET",
			"/missions/pool?categories=PvP&gamemode=Payload&map=pl_upward"
		);
		expect(res.status).toBe(200);
		const pool = MissionPoolResponseSchema.parse(await res.json());
		expect(pool.items.map((i) => i.key).sort()).toEqual(["caps", "kills"]);
		const other = MissionPoolResponseSchema.parse(
			await (
				await sim.request("GET", "/missions/pool?categories=Zombie&map=zs_x")
			).json()
		);
		expect(other.items.map((i) => i.key)).toEqual(["zombies"]);
		expect(other.rev).toBe(pool.rev);
		expect(
			(await sim.request("GET", "/missions/pool?map=%27%3Bdrop")).status
		).toBe(400);
	});

	test("pure helpers", () => {
		expect(rarityFor(100)).toBe("Legendary");
		expect(rarityFor(85)).toBe("Epic");
		expect(rarityFor(70)).toBe("Rare");
		expect(rarityFor(45)).toBe("Uncommon");
		expect(rarityFor(1)).toBe("Common");
		expect(
			missionMatches(
				{ gamemode: "Co-Op", map: "mvm_" },
				{ categories: ["Co-Op"], gamemode: "", map: "mvm_decoy" }
			)
		).toBe(false);
		expect(
			missionMatches(
				{ gamemode: "Co-Op", map: "mvm_decoy" },
				{ categories: ["Co-Op"], gamemode: "", map: "mvm_decoy" }
			)
		).toBe(true);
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

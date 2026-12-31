// Battle pass: XP and level items from quests, the maxed pass, and the track.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
	BattlepassProgressModel,
	BattlepassRewardModel,
	CampaignModel,
	InventoryItemModel,
	ItemHistoryModel,
} from "@hype/db";
import {
	BattlepassSectionSchema,
	BattlepassTrackSchema,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import {
	hold,
	joined,
	noDrop,
	type Oid,
	profileOf,
	quest,
	questsSection,
	storeItem,
} from "./quests-law.fixtures";

const A = "76561198000004321";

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

/** The player is on `level` of the pass and finishes a quest that brings the next one. */
async function levelUpFrom(
	sim: SimServer,
	steamId: string,
	campaignId: Oid,
	level: number
) {
	const userId = (await profileOf(steamId))?.userId;
	await BattlepassProgressModel.updateOne(
		{ campaignId, userId },
		{ $set: { level, steamId, xp: 95 } },
		{ upsert: true }
	);
	const id = await hold(steamId, await quest({ points: 1, reward: 10 }));
	sim.counter(steamId, `quest:${id}`, 1);
	sim.flushCounters(steamId);
	await sim.flush();
	const progress = await BattlepassProgressModel.findOne({
		campaignId,
		userId,
	}).lean();
	expect(progress?.level).toBe(level + 1);
}

const copiesOf = async (steamId: string, itemId: Oid) =>
	await InventoryItemModel.countDocuments({
		itemId,
		userId: (await profileOf(steamId))?.userId,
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

	test("an item that came back on a later level is given once (#5054)", async () => {
		const had = A;
		const missed = "76561198000004322";
		const before = "76561198000004323";
		const { campaign: c, items } = await campaign(3);
		const item = items[0] as Oid;
		const sim = await createSimServer(app);
		await joined(sim, had, missed, before);
		await Promise.all([had, missed, before].map(noDrop));
		await levelUpFrom(sim, had, c._id, 0);
		expect(await copiesOf(had, item)).toBe(1);

		// Taken out, and back at the end of the pass.
		await BattlepassRewardModel.deleteOne({ campaignId: c._id, itemId: item });
		await BattlepassRewardModel.create({
			campaignId: c._id,
			itemId: item,
			level: 4,
			returned: true,
		});
		// Got it when the history did not keep what an item was earned with.
		const userId = (await profileOf(before))?.userId as Oid;
		await ItemHistoryModel.create({
			at: new Date(),
			event: "created",
			holderId: userId,
			itemId: item,
			location: "inventory",
			origin: "reward",
			refType: "GameEvent",
			seq: 0,
			serial: 900_001,
			toUserId: userId,
			userIds: [userId],
		});

		await levelUpFrom(sim, had, c._id, 3);
		await levelUpFrom(sim, missed, c._id, 3);
		await levelUpFrom(sim, before, c._id, 3);
		expect(await copiesOf(had, item)).toBe(1);
		expect(await copiesOf(missed, item)).toBe(1);
		expect(await copiesOf(before, item)).toBe(0);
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

	test("a season's own pass pays its XP on top of the normal reward", async () => {
		const { campaign: c } = await campaign(3);
		await CampaignModel.updateOne(
			{ _id: c._id },
			{ $set: { seasonNumber: 9 } }
		);
		const [normal, hard] = await Promise.all([
			quest({ points: 1, reward: 5 }),
			quest({ points: 1, reward: 10 }),
		]);
		const sim = await createSimServer(app);
		await joined(sim, A);
		await noDrop(A);
		const ids = [await hold(A, normal), await hold(A, hard)];
		const { items } = await questsSection(sim, A);
		expect(ids.map((id) => items.find((i) => i.id === id)?.reward)).toEqual([
			{ battlepassXp: 5, gems: 100, xp: 2000 },
			{ battlepassXp: 10, gems: 200, xp: 4000 },
		]);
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

// Season battle passes (#532, ./pass.ts): one pass per season with a bounded
// track, opened once however often the job runs, on the season's own dates.
// Shared setup in seasons.fixtures.ts.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
	BattlepassRewardModel,
	CampaignModel,
	SeasonModel,
	StoreItemModel,
} from "@hype/db";

import { CHEST_ITEM_IDS } from "../../game/economy/levelup";
import { activeCampaign } from "../../game/quests-law/battlepass";
import { createCampaign, updateCampaign } from "../admin";
import { getBattlepass, listCampaigns } from "../battlepass";
import { SEASON_PASS_LEVELS, seasonPassChest, syncSeasonPasses } from "./pass";
import { ensureSeasons } from "./seasons";
import {
	DEC_2026,
	NOV_2026,
	S1_END,
	setupSeasonsDatabase,
} from "./seasons.fixtures";

setupSeasonsDatabase();

beforeAll(async () => {
	await Promise.all(
		[BattlepassRewardModel, CampaignModel, StoreItemModel].map((m) => m.init())
	);
});

beforeEach(async () => {
	await Promise.all([
		BattlepassRewardModel.deleteMany({}),
		CampaignModel.deleteMany({}),
		StoreItemModel.deleteMany({}),
	]);
	await StoreItemModel.create(
		Object.entries(CHEST_ITEM_IDS).map(([quality, legacyId]) => ({
			legacyId,
			name: "Chest",
			quality,
		}))
	);
	await ensureSeasons(NOV_2026);
});

const passes = () => CampaignModel.find({}).sort({ startsAt: 1 }).lean();

describe("season battle pass", () => {
	test("the track: 50 levels, one chest each, the best one last", () => {
		const track = Array.from({ length: SEASON_PASS_LEVELS }, (_, i) =>
			seasonPassChest(i + 1)
		);
		const count = (rarity: string) => track.filter((r) => r === rarity).length;
		expect(track.at(-1)).toBe("Legendary");
		expect(count("Legendary")).toBe(1);
		expect(count("Epic")).toBe(1);
		expect(count("Rare")).toBe(4);
		expect(count("Uncommon")).toBe(20);
		expect(count("Common")).toBe(24);
	});

	test("opens the running season's pass once, with its dates and track", async () => {
		const runs = await Promise.all([
			syncSeasonPasses(NOV_2026),
			syncSeasonPasses(NOV_2026),
		]);
		expect(runs.filter((r) => r.created === 1)).toHaveLength(1);
		expect(await syncSeasonPasses(NOV_2026)).toEqual({
			created: null,
			missing: [],
			moved: [],
		});
		const [pass, ...more] = await passes();
		expect(more).toHaveLength(0);
		expect(pass).toMatchObject({
			endsAt: S1_END,
			name: "Season 1",
			seasonNumber: 1,
			slug: "season-1",
		});
		expect(await BattlepassRewardModel.countDocuments({})).toBe(50);
		const detail = await getBattlepass("season-1", null);
		expect(detail?.maxLevel).toBe(50);
		expect(detail?.levels.every((l) => l.items.length === 1)).toBe(true);
		expect(await activeCampaign(NOV_2026)).toMatchObject({
			maxLevel: 50,
			seasonNumber: 1,
		});
	});

	test("follows its season's end; what staff changed stays", async () => {
		await syncSeasonPasses(NOV_2026);
		await CampaignModel.updateOne(
			{ seasonNumber: 1 },
			{ $set: { name: "First Season" } }
		);
		const endsAt = new Date("2026-12-20T16:00:00Z");
		await SeasonModel.updateOne({ number: 1 }, { $set: { endsAt } });
		expect((await syncSeasonPasses(DEC_2026)).moved).toEqual([1]);
		const [pass] = await passes();
		expect(pass).toMatchObject({ endsAt, name: "First Season" });
	});

	test("the next season gets its own pass, and the old one is over", async () => {
		await syncSeasonPasses(NOV_2026);
		await ensureSeasons(DEC_2026);
		expect((await syncSeasonPasses(DEC_2026)).created).toBe(2);
		expect((await activeCampaign(DEC_2026))?.slug).toBe("season-2");
		expect((await passes()).map((p) => p.seasonNumber)).toEqual([1, 2]);
	});

	test("the next pass is there when its season starts", async () => {
		await syncSeasonPasses(NOV_2026);
		const before = (minutes: number) =>
			new Date(S1_END.getTime() - minutes * 60_000);
		expect((await syncSeasonPasses(before(60))).created).toBeNull();
		const runs = await Promise.all([
			syncSeasonPasses(before(10)),
			syncSeasonPasses(before(10)),
		]);
		expect(runs.filter((r) => r.created === 2)).toHaveLength(1);
		// The old pass runs to the last moment, the new one from the first.
		expect((await activeCampaign(before(1)))?.slug).toBe("season-1");
		expect((await activeCampaign(S1_END))?.slug).toBe("season-2");
		// The rollover opens the season later: the pass has its dates already.
		await ensureSeasons(S1_END);
		expect(await syncSeasonPasses(S1_END)).toEqual({
			created: null,
			missing: [],
			moved: [],
		});
	});

	test("a pass made early moves when staff extend the running season", async () => {
		await syncSeasonPasses(NOV_2026);
		const at = new Date(S1_END.getTime() - 10 * 60_000);
		await syncSeasonPasses(at);
		const endsAt = new Date("2099-02-28T15:59:00Z");
		await SeasonModel.updateOne({ number: 1 }, { $set: { endsAt } });
		expect((await syncSeasonPasses(at)).moved.sort()).toEqual([1, 2]);
		expect((await passes())[1]).toMatchObject({
			endsAt: new Date("2099-04-01T00:00:00Z"),
			seasonNumber: 2,
			startsAt: endsAt,
		});
		expect((await activeCampaign(DEC_2026))?.slug).toBe("season-1");
		// Its season is far away again: players do not see it in the list.
		expect((await listCampaigns()).map((c) => c.slug)).toEqual(["season-1"]);
	});

	test("a missing chest item opens nothing, and the next run does", async () => {
		await StoreItemModel.deleteOne({ legacyId: CHEST_ITEM_IDS.Epic });
		const run = await syncSeasonPasses(NOV_2026);
		expect(run).toEqual({
			created: null,
			missing: [CHEST_ITEM_IDS.Epic],
			moved: [],
		});
		expect(await passes()).toHaveLength(0);
		await StoreItemModel.create({
			legacyId: CHEST_ITEM_IDS.Epic,
			name: "Chest",
			quality: "Epic",
		});
		expect((await syncSeasonPasses(NOV_2026)).created).toBe(1);
	});

	test("staff change the pass, but not its dates", async () => {
		await syncSeasonPasses(NOV_2026);
		const [pass] = await passes();
		const id = String(pass?._id);
		const renamed = await updateCampaign(id, {
			endsAt: S1_END,
			name: "Autumn pass",
		});
		expect(renamed.name).toBe("Autumn pass");
		await expect(
			updateCampaign(id, { endsAt: DEC_2026 })
		).rejects.toMatchObject({ code: "SEASON_PASS_DATES", status: 409 });
	});
});

describe("a battle pass that staff make", () => {
	const input = {
		banner: "",
		endsAt: S1_END,
		name: "Winter pass",
		slug: "winter",
		startsAt: NOV_2026,
	};
	/** After the start of both passes: the one that started last gets the XP. */
	const LATER = new Date(NOV_2026.getTime() + 60_000);

	test("is not on before it has rewards, and the season's pass goes on", async () => {
		await syncSeasonPasses(NOV_2026);
		const refused = { code: "PASS_NEEDS_REWARDS", status: 409 };
		await expect(
			(async () => await createCampaign({ ...input, enabled: true }))()
		).rejects.toMatchObject(refused);
		const { id } = await createCampaign({ ...input, enabled: false });
		await expect(updateCampaign(id, { enabled: true })).rejects.toMatchObject(
			refused
		);
		expect((await activeCampaign(LATER))?.slug).toBe("season-1");

		const item = await StoreItemModel.findOne({}).orFail();
		await BattlepassRewardModel.create({
			campaignId: id,
			itemId: item._id,
			level: 1,
		});
		expect((await updateCampaign(id, { enabled: true })).enabled).toBe(true);
		expect((await activeCampaign(LATER))?.slug).toBe("winter");
	});

	test("can be switched off without rewards", async () => {
		const { id } = await createCampaign({ ...input, enabled: false });
		expect((await updateCampaign(id, { enabled: false })).enabled).toBe(false);
	});
});

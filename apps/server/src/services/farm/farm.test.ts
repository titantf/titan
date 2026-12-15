// Titan Farm services against a real replica set: drips from the server
// clock, plant/water/harvest rules, exactly-once harvest under concurrency,
// the weekly cap, the Seed Shop and the daily check-in.
import { describe, expect, test } from "bun:test";
import { FARM_RULES, farmCrop } from "@hype/contracts/farm-catalog";
import {
	FarmHarvestModel,
	FarmWeekModel,
	InventoryItemModel,
	ProfileModel,
	StoreItemModel,
	XpEntryModel,
} from "@hype/db";

import { race, setupTestDb } from "../commerce/test-helpers";
import {
	buyFarmSeeds,
	checkInFarm,
	getFarm,
	harvestFarm,
	plantFarm,
	waterFarm,
} from "./farm";
import {
	at,
	creditsOf,
	DAY_MS,
	LUCKY,
	ledger,
	opts,
	player,
	plotOf,
	ripe,
	stock,
	T0,
} from "./test-helpers";

setupTestDb("farm");

const MIN = 60_000;

describe("a new farm", () => {
	test("starts with a full meter and one Sentry Squash seed", async () => {
		const p = await player();
		const state = await getFarm(p.id, opts(T0));
		expect(state.drips).toBe(50);
		expect(state.nextDripInSeconds).toBeNull();
		expect(state.seeds.squash).toBe(1);
		expect(state.crop).toBeNull();
		expect(state.week).toEqual({
			capCents: FARM_RULES.weeklyCapCents,
			paidCents: 0,
			resetsAt: "2026-12-07T00:00:00.000Z",
		});
		// Reading writes nothing.
		expect(await plotOf(p.userId)).toBeNull();
	});
});

describe("plant", () => {
	test("plants a seed from the bag", async () => {
		const p = await player();
		const { state } = await plantFarm(p.id, "squash", opts(T0));
		expect(state.crop).toMatchObject({ id: "squash", stage: 0, water: 0 });
		expect(state.seeds.squash).toBe(0);
	});

	test("refuses a crop with no seed and writes nothing", async () => {
		const p = await player();
		await expect(plantFarm(p.id, "pumpkin", opts(T0))).rejects.toMatchObject({
			code: "NO_SEED",
			status: 409,
		});
		const state = await getFarm(p.id, opts(T0));
		expect(state.crop).toBeNull();
		expect(state.seeds.squash).toBe(1);
	});

	test("one crop at a time", async () => {
		const p = await player();
		await stock(p.userId, { seeds: { cabbage: 1, squash: 1 } });
		await plantFarm(p.id, "squash", opts(T0));
		await expect(plantFarm(p.id, "cabbage", opts(T0))).rejects.toMatchObject({
			code: "FIELD_IN_USE",
		});
		expect((await plotOf(p.userId))?.seeds).toMatchObject({ cabbage: 1 });
	});
});

describe("water and stages", () => {
	test("1, 10 and all spend drips and move the crop through every stage", async () => {
		const p = await player();
		await stock(p.userId, { drips: 50, seeds: { squash: 1 } });
		await plantFarm(p.id, "squash", opts(T0));
		const need = farmCrop("squash").water;
		const one = await waterFarm(p.id, 1, opts(T0));
		expect(one.poured).toBe(1);
		expect(one.state.drips).toBe(49);
		const ten = await waterFarm(p.id, 10, opts(T0));
		expect(ten.state.crop?.stage).toBe(0);
		await waterFarm(p.id, 10, opts(T0));
		const tree = await getFarm(p.id, opts(T0));
		expect(tree.crop?.water).toBe(21);
		// 21 of 60 is 35%: past the Tree line (30%).
		expect(tree.crop?.stageName).toBe("Tree");
		const all = await waterFarm(p.id, "all", opts(T0));
		expect(all.poured).toBe(29);
		expect(all.state.crop?.stage).toBe(2);
		expect(all.state.crop?.stageName).toBe("Fruit");
		expect(all.state.drips).toBe(0);
		await expect(waterFarm(p.id, 1, opts(T0))).rejects.toMatchObject({
			code: "NO_DRIPS",
		});
		// 10 drips regen in 40 minutes: enough to finish (need - 50 = 10).
		const later = await waterFarm(p.id, "all", opts(at(40 * MIN)));
		expect(later.poured).toBe(need - 50);
		expect(later.state.crop?.stageName).toBe("Harvest");
		expect(later.state.canHarvest).toBe(true);
		await expect(waterFarm(p.id, 1, opts(at(40 * MIN)))).rejects.toMatchObject({
			code: "CROP_RIPE",
		});
	});

	test("drips come from the server clock: a long time offline fills to 50 only", async () => {
		const p = await player();
		await stock(p.userId, { drips: 0, seeds: { pumpkin: 1 } });
		await plantFarm(p.id, "pumpkin", opts(T0));
		expect((await getFarm(p.id, opts(at(8 * MIN)))).drips).toBe(2);
		const after = await getFarm(p.id, opts(at(30 * DAY_MS)));
		expect(after.drips).toBe(50);
		const all = await waterFarm(p.id, "all", opts(at(30 * DAY_MS)));
		expect(all.poured).toBe(50);
	});

	test("watering with no crop is refused", async () => {
		const p = await player();
		await expect(waterFarm(p.id, 1, opts(T0))).rejects.toMatchObject({
			code: "NO_CROP",
		});
	});
});

describe("harvest", () => {
	test("before ripe is refused and pays nothing", async () => {
		const p = await player();
		await stock(p.userId, { crop: { cropId: "corn", water: 299 } });
		await expect(harvestFarm(p.id, opts(T0))).rejects.toMatchObject({
			code: "NOT_RIPE",
		});
		expect(await ledger(p.userId, "farm.harvest")).toHaveLength(0);
		await expect(
			harvestFarm((await player()).id, opts(T0))
		).rejects.toMatchObject({ code: "NO_CROP" });
	});

	test("pays credits (ledger farm.harvest) and XP, and empties the field", async () => {
		const p = await player();
		await ripe(p.userId, "corn");
		const corn = farmCrop("corn");
		const { harvest, state } = await harvestFarm(p.id, opts(T0));
		expect(harvest).toEqual({
			cappedCents: 0,
			creditsCents: corn.creditsCents,
			cropId: "corn",
			item: null,
			seedBack: false,
			xp: corn.xp,
		});
		expect(state.crop).toBeNull();
		expect(state.harvests).toBe(1);
		expect(state.week.paidCents).toBe(corn.creditsCents);
		expect(await creditsOf(p.userId)).toBe(corn.creditsCents);
		const rows = await ledger(p.userId, "farm.harvest");
		expect(rows).toHaveLength(1);
		expect(rows[0]?.refType).toBe("FarmHarvest");
		const profile = await ProfileModel.findOne({ userId: p.userId }).lean();
		expect(profile?.score).toBe(corn.xp);
		// The XP side of the ledger: same reason and ref, the score after it.
		const xpRows = await XpEntryModel.find({ userId: p.userId }).lean();
		expect(
			xpRows.map((r) => [r.reason, r.refType, r.refId, r.delta, r.balanceAfter])
		).toEqual([
			["farm.harvest", "FarmHarvest", rows[0]?.refId, corn.xp, corn.xp],
		]);
	});

	test("concurrent harvests of one crop pay exactly once", async () => {
		const p = await player();
		await ripe(p.userId, "pumpkin");
		const { ok, failed } = await race(8, () => harvestFarm(p.id, opts(T0)));
		expect(ok).toHaveLength(1);
		expect(failed).toHaveLength(7);
		expect(await ledger(p.userId, "farm.harvest")).toHaveLength(1);
		expect(await XpEntryModel.countDocuments({ userId: p.userId })).toBe(1);
		expect(await FarmHarvestModel.countDocuments({ userId: p.userId })).toBe(1);
		expect(await creditsOf(p.userId)).toBe(farmCrop("pumpkin").creditsCents);
	});

	test("the weekly cap holds back credits until the UTC week resets", async () => {
		const p = await player();
		const pumpkin = farmCrop("pumpkin");
		await FarmWeekModel.create({
			paidCents: FARM_RULES.weeklyCapCents - 1000,
			userId: p.userId,
			week: "2026-11-30",
		});
		await ripe(p.userId, "pumpkin");
		const first = await harvestFarm(p.id, opts(T0));
		expect(first.harvest.creditsCents).toBe(1000);
		expect(first.harvest.cappedCents).toBe(pumpkin.creditsCents - 1000);
		expect(first.harvest.xp).toBe(pumpkin.xp);
		expect(first.state.week.paidCents).toBe(FARM_RULES.weeklyCapCents);
		await ripe(p.userId, "pumpkin");
		const second = await harvestFarm(p.id, opts(at(DAY_MS)));
		expect(second.harvest.creditsCents).toBe(0);
		expect(await creditsOf(p.userId)).toBe(1000);
		// Monday 7 Dec 00:00 UTC: a new week.
		await ripe(p.userId, "pumpkin");
		const monday = new Date("2026-12-07T00:00:01Z");
		const third = await harvestFarm(p.id, opts(monday));
		expect(third.harvest.creditsCents).toBe(pumpkin.creditsCents);
		expect(third.state.week.paidCents).toBe(pumpkin.creditsCents);
	});

	test("concurrent harvests near the cap never pay past it", async () => {
		const users = await Promise.all([player(), player(), player()]);
		for (const u of users) {
			// biome-ignore lint/performance/noAwaitInLoops: test setup, one week row per player
			await FarmWeekModel.create({
				paidCents: FARM_RULES.weeklyCapCents - 100,
				userId: u.userId,
				week: "2026-11-30",
			});
			await ripe(u.userId, "squash");
		}
		await Promise.all(users.map((u) => harvestFarm(u.id, opts(T0))));
		for (const u of users) {
			// biome-ignore lint/performance/noAwaitInLoops: checks per player, in order
			const week = await FarmWeekModel.findOne({ userId: u.userId }).lean();
			expect(week?.paidCents).toBe(FARM_RULES.weeklyCapCents);
			expect(await creditsOf(u.userId)).toBe(100);
		}
	});

	test("lucky rolls: a seed back and an item that sells back for nothing", async () => {
		const p = await player();
		const pack = await StoreItemModel.create({
			function: "Item_EXPPack500",
			name: "EXP Pack 500",
			price: 900,
			type: "Consumable",
		});
		await ripe(p.userId, "wheat");
		const { harvest, state } = await harvestFarm(p.id, opts(T0, LUCKY));
		expect(harvest.seedBack).toBe(true);
		expect(state.seeds.wheat).toBe(1);
		expect(harvest.item).toEqual({
			id: String(pack._id),
			name: "EXP Pack 500",
		});
		const row = await InventoryItemModel.findOne({ userId: p.userId }).lean();
		expect(String(row?.itemId)).toBe(String(pack._id));
		expect(row?.paidPrice).toBe(0);
	});
});

describe("Seed Shop", () => {
	test("buys seeds with credits (ledger farm.seed_buy)", async () => {
		const p = await player(5000);
		const res = await buyFarmSeeds(p.id, "corn", 2, opts(T0));
		const cost = farmCrop("corn").priceCents * 2;
		expect(res.costCents).toBe(cost);
		expect(res.balanceCents).toBe(5000 - cost);
		expect(res.state.seeds.corn).toBe(2);
		const rows = await ledger(p.userId, "farm.seed_buy");
		expect(rows.map((r) => r.delta)).toEqual([-cost]);
	});

	test("too few credits is refused and gives no seeds", async () => {
		const p = await player(farmCrop("pumpkin").priceCents - 1);
		await expect(
			buyFarmSeeds(p.id, "pumpkin", 1, opts(T0))
		).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });
		expect((await getFarm(p.id, opts(T0))).seeds.pumpkin).toBe(0);
		expect(await creditsOf(p.userId)).toBe(farmCrop("pumpkin").priceCents - 1);
	});
});

describe("daily check-in", () => {
	test("bonus drips above 50 and one seed, once per UTC day", async () => {
		const p = await player();
		const first = await checkInFarm(p.id, opts(T0, LUCKY));
		expect(first.drips).toBe(FARM_RULES.checkInDrips);
		expect(first.state.drips).toBe(50 + FARM_RULES.checkInDrips);
		expect(first.seed).toBe("squash");
		expect(first.state.seeds.squash).toBe(2);
		expect(first.state.checkIn.done).toBe(true);
		await expect(
			checkInFarm(p.id, opts(at(13 * 60 * MIN)))
		).rejects.toMatchObject({ code: "ALREADY_CHECKED_IN" });
		const next = await checkInFarm(p.id, opts(at(15 * 60 * MIN)));
		expect(next.state.drips).toBe(50 + 2 * FARM_RULES.checkInDrips);
	});

	test("bonus stops at 150", async () => {
		const p = await player();
		await stock(p.userId, { drips: 140 });
		const res = await checkInFarm(p.id, opts(T0));
		expect(res.drips).toBe(10);
		expect(res.state.drips).toBe(150);
	});

	test("concurrent check-ins give one bonus", async () => {
		const p = await player();
		const { ok } = await race(5, () => checkInFarm(p.id, opts(T0)));
		expect(ok).toHaveLength(1);
		expect((await getFarm(p.id, opts(T0))).drips).toBe(70);
	});
});

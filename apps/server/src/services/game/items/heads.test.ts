// `items.head.keep` (#883): the head of a destroyed MvM robot becomes a real
// inventory copy; one definition per class and size, one found entry per copy.
//
// Run: bun test src/services/game/items/heads.test.ts (test env, see BRIEF)
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	BOSS_HEADS,
	BOSS_HEADS_PER_DAY,
	bossHeadName,
} from "@hype/contracts/boss-heads";
import { SLENDER_HEADS } from "@hype/contracts/slender-heads";
import {
	FoundEntryModel,
	GamePlayerStateModel,
	InventoryItemModel,
	ItemDropModel,
	StoreItemModel,
} from "@hype/db";
import { ROBOT_HEAD_ITEM_TYPE, type RobotHead } from "@hype/game-contract";

import type { App } from "../../../app";
import { utcDayKey } from "../economy/clock";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

const A = "76561198000004322";

let app: App;

beforeAll(async () => {
	app = await setupGameTests(["FoundEntry", "StoreItem"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

async function keep(sim: SimServer, head: RobotHead) {
	const row = sim.emit("items.head.keep", A, { ...head });
	const { results } = await sim.flush();
	return results.get(sim.eventId(row.seq));
}

describe("items.head.keep", () => {
	test("adds the head as a copy that can be traded", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		const res = await keep(sim, { classType: 3, size: "giant" });
		expect(res?.status).toBe("applied");
		const result = res?.result as {
			inventoryId: string;
			name: string;
			quality: string;
		};
		expect(result.name).toBe("Giant Soldier Robot Head");
		expect(result.quality).toBe("Epic");

		const def = await StoreItemModel.findOne({
			weaponKey: "head:giant:3",
		}).lean();
		expect(def).toMatchObject({
			image: "art/items/robot-head-soldier-giant.webp",
			isGiftable: true,
			isMarketable: true,
			isTradable: true,
			name: "Giant Soldier Robot Head",
			quality: "Epic",
			type: ROBOT_HEAD_ITEM_TYPE,
		});
		const copy = await InventoryItemModel.findById(result.inventoryId).lean();
		expect(String(copy?.itemId)).toBe(String(def?._id));

		const found = await FoundEntryModel.find({
			"ref.id": result.inventoryId,
		}).lean();
		expect(found).toHaveLength(1);
		expect(found[0]).toMatchObject({ method: "drop", seenOn: "game" });
	});

	test("a head kept just before leaving waits for the next join (#3318)", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		sim.emit("items.head.keep", A, { classType: 3, size: "robot" });
		sim.disconnect(A);
		await sim.flush();
		const found = await FoundEntryModel.find({ steamId: A }).lean();
		expect(found).toHaveLength(1);
		expect(found[0]).toMatchObject({ method: "drop", seenOn: null });

		sim.connect(A);
		await sim.flush();
		const row = sim.emit("items.found.claim", A, {}, { immediate: true });
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(row.seq))?.result).toMatchObject({
			items: [{ method: "drop", name: "Soldier Robot Head" }],
		});
	});

	test("a head kept after coming back is told in game", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		sim.disconnect(A);
		sim.connect(A);
		sim.emit("items.head.keep", A, { classType: 3, size: "robot" });
		await sim.flush();
		expect(await FoundEntryModel.findOne({ steamId: A }).lean()).toMatchObject({
			seenOn: "game",
		});
	});

	test("one definition per class and size", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		await keep(sim, { classType: 1, size: "robot" });
		const again = await keep(sim, { classType: 1, size: "robot" });
		expect(again?.status).toBe("applied");
		expect(
			await StoreItemModel.countDocuments({ type: ROBOT_HEAD_ITEM_TYPE })
		).toBe(1);
	});

	test("an Engineer Robot, also on the item made before (#3247)", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		const def = { weaponKey: "head:robot:9" };
		const textAfterKeep = async () => {
			await keep(sim, { classType: 9, size: "robot" });
			return (await StoreItemModel.findOne(def).lean())?.description;
		};
		const text =
			"The head of an Engineer Robot, taken from its wreck in Mann vs. Machine.";
		expect(await textAfterKeep()).toBe(text);

		await StoreItemModel.updateOne(def, {
			$set: { description: text.replace("an Engineer", "a Engineer") },
		});
		expect(await textAfterKeep()).toBe(text);

		// A text that staff wrote stays.
		await StoreItemModel.updateOne(def, { $set: { description: "Mine." } });
		expect(await textAfterKeep()).toBe("Mine.");
	});

	test("every Sentry Buster has the same head", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		const res = await keep(sim, { classType: 4, size: "buster" });
		expect(res?.result).toMatchObject({ name: "Sentry Buster Head" });
		expect(
			await StoreItemModel.countDocuments({ weaponKey: "head:buster" })
		).toBe(1);
	});
});

describe("the head of a Freak Fortress boss (#4163)", () => {
	const hale = { boss: "saxtonhale", classType: 3, size: "ff2" } as const;

	async function joined() {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		return sim;
	}

	const heads = () => InventoryItemModel.countDocuments({ steamId: A });

	const keptToday = (day: string, bossHeads: number) =>
		GamePlayerStateModel.updateOne(
			{ steamId: A },
			{ $set: { "accrual.bossHeadDay": day, "accrual.bossHeads": bossHeads } },
			{ upsert: true }
		);

	test("is an item of its own that can be traded, given and sold", async () => {
		const res = await keep(await joined(), hale);
		expect(res?.result).toMatchObject({
			name: "Saxton Hale Head",
			quality: "Mythic",
		});
		expect(
			await StoreItemModel.findOne({ weaponKey: "head:ff2:saxtonhale" }).lean()
		).toMatchObject({
			image: "art/items/boss-head-saxtonhale.webp",
			isGiftable: true,
			isMarketable: true,
			isTradable: true,
			type: ROBOT_HEAD_ITEM_TYPE,
		});
		expect(
			await ItemDropModel.findOne({
				notable: { $in: [true, false] },
				steamId: A,
			}).lean()
		).toMatchObject({
			activity: "boss-head",
			how: "drop",
			quality: "Mythic",
		});
	});

	test("every boss has its own name", () => {
		const names = BOSS_HEADS.map(bossHeadName);
		expect(new Set(names).size).toBe(BOSS_HEADS.length);
		expect(names).toContain("Blitzkrieg Head");
	});

	test("a boss that is not in the table gives nothing", async () => {
		const sim = await joined();
		for (const head of [
			{ ...hale, boss: "nobody" },
			{ classType: 3, size: "ff2" } as const,
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one event after another
			expect(await keep(sim, head)).toMatchObject({
				code: "ITEM_NOT_FOUND",
				status: "rejected",
			});
		}
		expect(await heads()).toBe(0);
		expect(await StoreItemModel.countDocuments({})).toBe(0);
	});

	test("a full day keeps no more, robot heads still do", async () => {
		const sim = await joined();
		await keptToday(utcDayKey(new Date()), BOSS_HEADS_PER_DAY - 1);
		expect((await keep(sim, hale))?.status).toBe("applied");
		expect(await keep(sim, hale)).toMatchObject({
			code: "DAILY_LIMIT",
			status: "rejected",
		});
		expect(await heads()).toBe(1);
		expect((await keep(sim, { classType: 3, size: "robot" }))?.status).toBe(
			"applied"
		);
	});

	test("a new day starts at none", async () => {
		const sim = await joined();
		await keptToday("2026-01-01", BOSS_HEADS_PER_DAY);
		expect((await keep(sim, hale))?.status).toBe("applied");
		const state = await GamePlayerStateModel.findOne({ steamId: A }).lean<{
			accrual?: { bossHeads?: number };
		}>();
		expect(state?.accrual?.bossHeads).toBe(1);
	});

	test("a Slender Fortress head is an item of its own (#4593)", async () => {
		const sim = await joined();
		const sf = { classType: 3, size: "sf" } as const;
		expect(
			(await keep(sim, { ...sf, boss: "Slowerno" }))?.result
		).toMatchObject({ name: "Slowerno Head", quality: "Epic" });
		expect(
			await StoreItemModel.findOne({ weaponKey: "head:sf:slowerno" }).lean()
		).toMatchObject({
			image: "art/items/boss-head-sf-slowerno.webp",
			isTradable: true,
			type: ROBOT_HEAD_ITEM_TYPE,
		});
		expect(
			await ItemDropModel.findOne({
				notable: { $in: [true, false] },
				steamId: A,
			}).lean()
		).toMatchObject({ activity: "slender-head", how: "drop" });
		// The boxing version of a boss has the head of that boss.
		const boxing = await keep(sim, { ...sf, boss: "sett_boxing" });
		expect(boxing?.result).toMatchObject({ name: "Sett Head" });
		expect(await keep(sim, { ...sf, boss: "saxtonhale" })).toMatchObject({
			code: "ITEM_NOT_FOUND",
			status: "rejected",
		});
	});

	test("both modes share the heads of a day (#4593)", async () => {
		const sim = await joined();
		await keptToday(utcDayKey(new Date()), BOSS_HEADS_PER_DAY - 1);
		expect((await keep(sim, hale))?.status).toBe("applied");
		expect(
			await keep(sim, { boss: "scp096", classType: 3, size: "sf" })
		).toMatchObject({ code: "DAILY_LIMIT", status: "rejected" });
	});

	test("no two bosses have a head of the same name", () => {
		const names = [...BOSS_HEADS, ...SLENDER_HEADS].map(bossHeadName);
		expect(new Set(names).size).toBe(names.length);
	});
});

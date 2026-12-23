// `items.weapon.keep` (#1348): a weapon picked up from an MvM robot, giant or
// Legend becomes a real inventory copy carrying the weapon as it dropped; one
// definition per kept weapon name, one found entry per copy.
//
// Run: bun test src/services/game/items/weapons.test.ts (test env, see BRIEF)
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { FoundEntryModel, InventoryItemModel, StoreItemModel } from "@hype/db";
import { KEPT_WEAPON_ITEM_TYPE, type KeptWeapon } from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

const A = "76561198000004321";

let app: App;

beforeAll(async () => {
	app = await setupGameTests(["FoundEntry", "StoreItem"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

const MINIGUN: KeptWeapon = {
	attrs: [
		{ id: 2, value: 1.5 },
		{ id: 107, value: 0.5 },
	],
	classType: 6,
	defindex: 15,
	entityClass: "tf_weapon_minigun",
	slot: 0,
	source: "giant",
	title: "Giant Heavy's Minigun",
};

async function keep(sim: SimServer, weapon: KeptWeapon) {
	const row = sim.emit("items.weapon.keep", A, { ...weapon });
	const { results } = await sim.flush();
	return results.get(sim.eventId(row.seq));
}

describe("items.weapon.keep", () => {
	test("adds a copy carrying the weapon as it dropped", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		const res = await keep(sim, MINIGUN);
		expect(res?.status).toBe("applied");
		const result = res?.result as {
			inventoryId: string;
			name: string;
			quality: string;
		};
		expect(result.name).toBe("Giant Heavy's Minigun");
		expect(result.quality).toBe("Epic");

		const def = await StoreItemModel.findOne({
			weaponKey: "giant:15:Giant Heavy's Minigun",
		}).lean();
		expect(def).toMatchObject({
			isGiftable: false,
			isMarketable: false,
			isTradable: false,
			name: "Giant Heavy's Minigun",
			quality: "Epic",
			type: KEPT_WEAPON_ITEM_TYPE,
		});
		const copy = await InventoryItemModel.findById(result.inventoryId).lean();
		expect(String(copy?.itemId)).toBe(String(def?._id));
		expect(copy?.serial).toBeGreaterThan(0);
		// The lean copy types attrs as a Mongoose array; compare the values.
		expect(copy?.weapon as unknown).toEqual(MINIGUN);

		const found = await FoundEntryModel.find({
			"ref.id": result.inventoryId,
		}).lean();
		expect(found).toHaveLength(1);
		expect(found[0]).toMatchObject({ method: "drop", seenOn: "game" });
	});

	test("one definition per name; each copy keeps its own stats", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		const other: KeptWeapon = {
			...MINIGUN,
			attrs: [{ id: 2, value: 3 }],
		};
		const first = await keep(sim, MINIGUN);
		const second = await keep(sim, other);
		expect(second?.status).toBe("applied");
		const defs = await StoreItemModel.countDocuments({
			type: KEPT_WEAPON_ITEM_TYPE,
		});
		expect(defs).toBe(1);
		const copies = await Promise.all(
			[first, second].map((r) => {
				const { inventoryId } = (r?.result ?? {}) as { inventoryId: string };
				return InventoryItemModel.findById(inventoryId).lean();
			})
		);
		expect(copies.map((c) => c?.weapon?.attrs as unknown)).toEqual([
			MINIGUN.attrs,
			other.attrs,
		]);
	});

	test("a Legend's weapon is Legendary", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		const res = await keep(sim, {
			...MINIGUN,
			source: "legend",
			title: "Legend II · The Larper's Minigun",
		});
		expect(res?.result).toMatchObject({ quality: "Legendary" });
	});

	/** The weapon stored for `weapon`, kept by a player in game. */
	async function stored(weapon: KeptWeapon): Promise<unknown> {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		const res = await keep(sim, weapon);
		expect(res?.status).toBe("applied");
		const { inventoryId } = (res?.result ?? {}) as { inventoryId: string };
		return (await InventoryItemModel.findById(inventoryId).lean())?.weapon;
	}

	test("a copy keeps the wear and size it was picked up with", async () => {
		const worn = {
			...MINIGUN,
			durability: 512,
			maxDurability: 900,
			scale: 1.75,
		};
		expect(await stored(worn)).toEqual(worn);
	});

	test("wear is held to the source's maximum, and never 0", async () => {
		expect(
			await stored({ ...MINIGUN, durability: 5000, maxDurability: 5000 })
		).toMatchObject({ durability: 900, maxDurability: 900 });
		expect(
			await stored({ ...MINIGUN, durability: 900, source: "robot" })
		).toMatchObject({ durability: 400 });
		expect(
			await stored({ ...MINIGUN, durability: 0, maxDurability: 900 })
		).toMatchObject({ durability: 1, maxDurability: 900 });
		// No maximum is no wear data: full.
		expect(
			await stored({ ...MINIGUN, durability: 0, maxDurability: 0 })
		).toEqual(MINIGUN);
	});

	test("a Legend's weapon stores no wear", async () => {
		const legend: KeptWeapon = {
			...MINIGUN,
			source: "legend",
			title: "Legend II · The Larper's Minigun",
		};
		expect(
			await stored({ ...legend, durability: 10, maxDurability: 900 })
		).toEqual(legend);
	});
});

// `items.weapon.wear` (#1599): the durability of a kept weapon only goes down,
// and only a report that says the weapon broke removes the copy, once. Late,
// repeated and wrong reports never cost a player their weapon.
//
// Run: bun test src/services/game/items/weapon-wear.test.ts (test env, see BRIEF)
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { weaponSlotId } from "@hype/contracts/weapon-loadout";
import {
	InventoryItemModel,
	ItemHistoryModel,
	LoadoutSlotModel,
	ProfileModel,
} from "@hype/db";
import type { KeptWeapon } from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

const A = "76561198000004321";
const B = "76561198000000001";

let app: App;
let sim: SimServer;

beforeAll(async () => {
	app = await setupGameTests(["FoundEntry", "LoadoutSlot", "StoreItem"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	sim = await createSimServer(app);
	sim.connect(A);
	await sim.flush();
});

const MINIGUN: KeptWeapon = {
	attrs: [{ id: 2, value: 1.5 }],
	classType: 6,
	defindex: 15,
	entityClass: "tf_weapon_minigun",
	slot: 0,
	source: "giant",
	title: "Giant Heavy's Minigun",
};

async function run(
	type: string,
	steamId: string,
	payload: Record<string, unknown>
) {
	const row = sim.emit(type, steamId, payload);
	const { results } = await sim.flush();
	return results.get(sim.eventId(row.seq));
}

/** A weapon kept in game by A; its inventory id. */
async function kept(weapon: Partial<KeptWeapon> = {}): Promise<string> {
	const res = await run("items.weapon.keep", A, { ...MINIGUN, ...weapon });
	expect(res?.status).toBe("applied");
	const result = res?.result as { inventoryId: string } | undefined;
	return result?.inventoryId ?? "";
}

const wear = (
	inventoryId: string,
	durability: number,
	{ broken = false, steamId = A } = {}
) => run("items.weapon.wear", steamId, { broken, durability, inventoryId });

const stored = async (id: string) =>
	(await InventoryItemModel.findById(id).lean())?.weapon?.durability;

const wornOut = () =>
	ItemHistoryModel.find({ event: "destroyed" }, { via: 1 }).lean();

/** Pick the Heavy primary copy in the active preset (0). */
async function pick(inventoryId: string) {
	const copy = await InventoryItemModel.findById(inventoryId).lean();
	await LoadoutSlotModel.create({
		inventoryId,
		itemId: copy?.itemId,
		preset: 0,
		slot: weaponSlotId(MINIGUN.classType, MINIGUN.slot),
		steamId: A,
		userId: copy?.userId,
	});
}

async function gameWeapons() {
	const res = await sim.request("GET", `/players/${A}/weapons`);
	expect(res.status).toBe(200);
	const body = (await res.json()) as {
		weapons: { durability: number; inventoryId: string }[];
	};
	return body.weapons.map((w) => [w.inventoryId, w.durability]);
}

describe("items.weapon.wear", () => {
	test("durability goes down; a repeated or higher report changes nothing", async () => {
		const id = await kept({ durability: 800, maxDurability: 900 });
		expect(await wear(id, 500)).toMatchObject({
			result: { destroyed: false, durability: 500 },
			status: "applied",
		});
		for (const late of [500, 700, 100_000]) {
			// biome-ignore lint/performance/noAwaitInLoops: one report after the other
			expect(await wear(id, late)).toMatchObject({
				result: { destroyed: false, durability: 500 },
				status: "applied",
			});
		}
		expect(await stored(id)).toBe(500);
	});

	test("a copy kept without wear starts full", async () => {
		const id = await kept();
		expect((await wear(id, 900))?.result).toMatchObject({ durability: 900 });
		expect(await stored(id)).toBeUndefined();
		expect((await wear(id, 899))?.result).toMatchObject({ durability: 899 });
		expect(await stored(id)).toBe(899);
	});

	test("reports of one batch in any order leave the lowest number", async () => {
		const id = await kept();
		for (const durability of [300, 700, 450]) {
			sim.emit("items.weapon.wear", A, {
				broken: false,
				durability,
				inventoryId: id,
			});
		}
		await sim.drain();
		expect(await stored(id)).toBe(300);
	});

	test("another player's copy is refused", async () => {
		const id = await kept();
		sim.connect(B);
		await sim.flush();
		for (const broken of [false, true]) {
			// biome-ignore lint/performance/noAwaitInLoops: one report after the other
			expect(await wear(id, 0, { broken, steamId: B })).toMatchObject({
				code: "NOT_OWNED",
				status: "rejected",
			});
		}
		expect(await InventoryItemModel.countDocuments({ _id: id })).toBe(1);
		expect(await stored(id)).toBeUndefined();
	});

	test("durability 0 without broken keeps the copy at 1", async () => {
		const id = await kept();
		expect((await wear(id, 0))?.result).toEqual({
			destroyed: false,
			durability: 1,
		});
		expect(await stored(id)).toBe(1);
		expect(await wornOut()).toEqual([]);
	});

	test("broken removes the copy and its pick once, with one history entry", async () => {
		const id = await kept();
		const other = await kept();
		await pick(id);
		expect(await gameWeapons()).toEqual([[id, 900]]);

		expect(await wear(id, 0, { broken: true })).toMatchObject({
			result: { destroyed: true, durability: 0 },
			status: "applied",
		});
		expect(await InventoryItemModel.exists({ _id: id })).toBeNull();
		expect(await wornOut()).toMatchObject([{ via: "worn-out" }]);
		// The other copy of the same name does not take its place.
		expect(await gameWeapons()).toEqual([]);
		expect(await LoadoutSlotModel.countDocuments({})).toBe(0);

		for (const broken of [true, false]) {
			// biome-ignore lint/performance/noAwaitInLoops: one report after the other
			expect(await wear(id, 0, { broken })).toMatchObject({
				result: { destroyed: false, durability: 0 },
				status: "applied",
			});
		}
		expect(await wornOut()).toHaveLength(1);
		expect(await InventoryItemModel.exists({ _id: other })).not.toBeNull();
	});

	test("a broken report sent twice at once removes one copy", async () => {
		const id = await kept();
		sim.emit("items.weapon.wear", A, {
			broken: true,
			durability: 0,
			inventoryId: id,
		});
		await sim.flush({ concurrent: 3 });
		await sim.drain();
		expect(await InventoryItemModel.exists({ _id: id })).toBeNull();
		expect(await wornOut()).toHaveLength(1);
	});

	test("a bad payload never removes the copy", async () => {
		const id = await kept();
		const bad = [
			{ broken: true, durability: 5, inventoryId: id },
			{ broken: true, inventoryId: id },
			{ broken: "true", durability: 0, inventoryId: id },
			{ broken: true, durability: 0, extra: 1, inventoryId: id },
			{ durability: 0, inventoryId: id },
		];
		for (const payload of bad) {
			// biome-ignore lint/performance/noAwaitInLoops: one report after the other
			const res = await run("items.weapon.wear", A, payload);
			expect(res?.status).toBe("rejected");
		}
		expect(await InventoryItemModel.countDocuments({ _id: id })).toBe(1);
		expect(await stored(id)).toBeUndefined();
	});

	test("a Legend's weapon never wears or breaks", async () => {
		const id = await kept({ source: "legend" });
		for (const broken of [false, true]) {
			// biome-ignore lint/performance/noAwaitInLoops: one report after the other
			expect(await wear(id, 0, { broken })).toMatchObject({
				code: "NOT_WEARABLE",
				status: "rejected",
			});
		}
		expect(await InventoryItemModel.countDocuments({ _id: id })).toBe(1);
		expect(await stored(id)).toBeUndefined();
	});

	test("a wrapped weapon is not removed", async () => {
		const id = await kept();
		const profile = await ProfileModel.findOne({ steamId: A }).lean();
		await InventoryItemModel.updateOne(
			{ _id: id },
			{ $set: { wrap: { at: new Date(), by: profile?.userId } } }
		);
		expect(await wear(id, 0, { broken: true })).toMatchObject({
			code: "ITEM_WRAPPED",
			status: "rejected",
		});
		expect(await InventoryItemModel.countDocuments({ _id: id })).toBe(1);
	});

	test("a report sent after the player left still counts", async () => {
		const id = await kept();
		const sessionId = sim.sessionOf(A);
		sim.disconnect(A);
		await sim.flush();
		if (!sessionId) {
			throw new Error("no session");
		}
		// The outbox row carries the session it was made in.
		sim.state.sessions.set(A, sessionId);
		expect(await wear(id, 250)).toMatchObject({
			result: { destroyed: false, durability: 250 },
			status: "applied",
		});
	});
});

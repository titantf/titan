// The details of one copy (#1651): what each viewer is told, a kept weapon's
// stats and wear, and that a wrapped present says nothing.
import { beforeEach, describe, expect, test } from "bun:test";
import type { ItemDetails, ItemUseKind } from "@hype/contracts/item-details";
import { InventoryItemModel, mongoose, ProfileModel } from "@hype/db";

import { inventoryDetail } from "../game/items/reads";
import { clearCache } from "../stats/cache";
import { clearDropsCache, listDrops } from "./drops-views";
import {
	giveCopy,
	makePlayer,
	makeStoreItem,
	serialOfRow,
	setupHistoryDb,
} from "./history-test-helpers";
import { getItemHistory } from "./history-views";
import { detailsOfSerial } from "./item-details";
import { inspectItem, listInventory } from "./queries";
import { grantItems } from "./testing";

setupHistoryDb();
// The names of maps and missions are kept in memory for a while.
beforeEach(() => clearCache());

const UNKNOWN_SERIAL = 999_999_999;

const use = (details: ItemDetails | null | undefined, kind: ItemUseKind) =>
	details?.uses.find((entry) => entry.kind === kind);

async function setUp(type = "Hat") {
	const owner = await makePlayer("Owner");
	const item = await makeStoreItem({ type });
	const { id, serial } = await giveCopy(owner, item._id);
	const set = (fields: Record<string, unknown>) =>
		InventoryItemModel.updateOne({ _id: id }, { $set: fields });
	return {
		id,
		serial,
		set,
		viewer: { id: String(owner.userId), role: "user" },
	};
}

describe("details of a copy", () => {
	test("tells only the owner that a copy is their favourite", async () => {
		const { serial, set, viewer } = await setUp();
		await set({ favourite: true });
		const mine = await detailsOfSerial(serial, viewer);
		expect(use(mine, "trade")).toMatchObject({ allowed: false });
		expect(use(mine, "trade")?.note).toContain("Favourite");
		const visitor = await detailsOfSerial(serial, null);
		expect(use(visitor, "trade")).toEqual({
			allowed: true,
			kind: "trade",
			note: null,
		});
	});

	test("tells only the owner how they got a copy (#1963)", async () => {
		const owner = await makePlayer("Owner");
		const item = await makeStoreItem();
		const earned = { kind: "contract" as const, name: "Rocket Man" };
		const [id] = await grantItems(owner, item._id, 1, undefined, {
			cause: { activity: "contract", earned, origin: "reward" },
		});
		const serial = await serialOfRow(String(id));
		const viewer = { id: String(owner.userId), role: "user" };
		expect((await detailsOfSerial(serial, viewer))?.earned).toEqual(earned);
		expect((await inspectItem(String(id), viewer))?.details?.earned).toEqual(
			earned
		);
		expect((await detailsOfSerial(serial, null))?.earned).toBeUndefined();
		// The public feed names it too, unless the player is private.
		clearDropsCache();
		expect(
			(await listDrops({ quality: "Common" }, { limit: 5 })).items[0]?.earned
		).toEqual(earned);
		await ProfileModel.updateOne(
			{ userId: owner.userId },
			{ $set: { "settings.privateProfile": true } }
		);
		clearDropsCache();
		expect(
			(await listDrops({ quality: "Common" }, { limit: 5 })).items[0]?.earned
		).toEqual({
			kind: "contract",
		});
	});

	test("tells only the owner that a copy is on hold, and until when (#483)", async () => {
		const { id, serial, set, viewer } = await setUp();
		const heldUntil = new Date(Date.now() + 3_600_000);
		await set({ heldUntil });
		const mine = await detailsOfSerial(serial, viewer);
		expect(mine?.hold).toMatchObject({
			reason: "bought",
			until: heldUntil.toISOString(),
		});
		for (const kind of ["trade", "gift", "market"] as const) {
			expect(use(mine, kind)).toMatchObject({
				allowed: false,
				note: mine?.hold?.text,
			});
		}
		const shown = await inspectItem(id, viewer);
		expect(shown?.details?.hold).toEqual(mine?.hold ?? null);
		expect(shown?.actions).toMatchObject({
			refusals: { market: mine?.hold?.text },
		});
		const visitor = await detailsOfSerial(serial, null);
		expect(visitor?.hold).toBeNull();
		expect(use(visitor, "trade")?.allowed).toBe(true);
	});

	test("says that the shop does not buy a copy of a repeat set crate (#2038)", async () => {
		const { serial, set, viewer } = await setUp();
		await set({ noResale: true, paidPrice: 0 });
		for (const who of [viewer, null]) {
			// biome-ignore lint/performance/noAwaitInLoops: one viewer after the other
			const details = await detailsOfSerial(serial, who);
			expect(use(details, "shop")).toMatchObject({
				allowed: false,
				note: "The shop does not buy it.",
			});
			expect(use(details, "trade")?.allowed).toBe(true);
			expect(use(details, "market")?.allowed).toBe(true);
		}
	});

	test("says that the shop does not buy a copy that cost nothing (#4271)", async () => {
		const { serial, set, viewer } = await setUp();
		await set({ paidPrice: 0 });
		expect(use(await detailsOfSerial(serial, viewer), "shop")).toMatchObject({
			allowed: false,
			note: "The shop does not buy it.",
		});
		await set({ paidPrice: 1 });
		expect(use(await detailsOfSerial(serial, viewer), "shop")?.allowed).toBe(
			true
		);
	});

	test("says how far an item that levels while worn is (#300)", async () => {
		const trail = await setUp("Trail");
		await trail.set({ level: 12 });
		expect(await detailsOfSerial(trail.serial, null)).toMatchObject({
			level: 12,
			levelXp: 0,
		});
		await trail.set({ levelXp: 1200 });
		const shown = await inspectItem(trail.id, trail.viewer);
		expect(shown?.details?.levelXp).toBe(1200);
		// The panel of the game says it under the item's text.
		const panel = await inventoryDetail(
			new mongoose.Types.ObjectId(trail.viewer.id),
			0,
			trail.id
		);
		expect(panel?.level).toBe(12);
		expect(panel?.description).toContain("1,200 of 3,450 XP to level 13");
	});

	test("has no XP for a copy without a level", async () => {
		const plain = await setUp("Trail");
		expect((await detailsOfSerial(plain.serial, null))?.levelXp).toBeNull();
	});

	for (const type of ["Chest", "Consumable", "Pet"]) {
		test(`has no XP for a ${type}, which is not worn or has its own`, async () => {
			const copy = await setUp(type);
			await copy.set({ level: 12, levelXp: 5 });
			expect((await detailsOfSerial(copy.serial, null))?.levelXp).toBeNull();
		});
	}

	test("has a kept weapon's stats, class and wear", async () => {
		const { serial, set } = await setUp("Custom Weapon");
		await set({
			weapon: {
				attrs: [
					{ id: 411, value: 3 },
					{ id: 2, value: 1.5 },
				],
				classType: 6,
				defindex: 15,
				entityClass: "tf_weapon_minigun",
				slot: 0,
				source: "giant",
				title: "Giant Heavy's Minigun",
			},
		});
		const details = await detailsOfSerial(serial, null);
		expect(details?.weapon).toEqual({
			body: null,
			classType: 6,
			defindex: 15,
			fits: "Heavy primary",
			held: [],
			slot: 0,
			source: "giant",
			stats: [
				{ text: "+50% damage bonus", tone: "good" },
				{ text: "+3 degrees random projectile deviation", tone: "bad" },
			],
			tier: "base",
		});
	});

	test("says where a kept weapon dropped, and not in a present (#1652)", async () => {
		const { id, serial, set, viewer } = await setUp("Custom Weapon");
		await set({
			weapon: {
				attrs: [],
				classType: 6,
				defindex: 15,
				entityClass: "tf_weapon_minigun",
				from: {
					carrier: "Giant Heavy",
					map: "mvm_coaltown",
					mission: "mvm_coaltown_advanced",
					serverId: "64b000000000000000000001",
					serverName: "MvM #1",
					wave: 4,
				},
				slot: 0,
				source: "giant",
				title: "Giant Heavy's Minigun",
			},
		});
		const from = {
			carrier: "Giant Heavy",
			mission: { id: "mvm_coaltown_advanced", name: "Ctrl+Alt+Destruction" },
			server: "MvM #1",
			wave: 4,
		};
		const card = await detailsOfSerial(serial, null);
		expect(card?.weapon?.from).toMatchObject(from);
		const shown = await inspectItem(id, viewer);
		expect(shown?.details?.weapon?.from).toMatchObject(from);
		await set({ wrap: { at: new Date(), by: null } });
		expect(await detailsOfSerial(serial, null)).toBeNull();
	});

	test("a broken weapon can be put to no use, and says so", async () => {
		const { serial, set, viewer } = await setUp("Custom Weapon");
		const offered = async () =>
			(
				await listInventory(viewer.id, {
					limit: 50,
					mode: "inspect",
					order: 1,
					page: 1,
					tradable: true,
				})
			).total;
		expect(await offered()).toBe(1);
		expect(use(await detailsOfSerial(serial, null), "trade")?.allowed).toBe(
			true
		);
		await set({
			weapon: {
				attrs: [],
				brokenAt: new Date(),
				classType: 6,
				defindex: 15,
				durability: 0,
				entityClass: "tf_weapon_minigun",
				slot: 0,
				source: "giant",
				title: "Giant Heavy's Minigun",
			},
		});
		const uses = (await detailsOfSerial(serial, null))?.uses ?? [];
		expect(uses).not.toHaveLength(0);
		for (const { allowed, note } of uses) {
			expect([allowed, note]).toEqual([
				false,
				"Broken: nothing can be done with it.",
			]);
		}
		// The pickers of what to list or trade leave it out.
		expect(await offered()).toBe(0);
	});

	test("has what a Mythic weapon gives its holder", async () => {
		const { serial, set } = await setUp("Custom Weapon");
		await set({
			weapon: {
				attrs: [],
				classType: 6,
				defindex: 15,
				entityClass: "tf_weapon_minigun",
				robot: {
					attrs: [{ id: 107, value: 1.2 }],
					health: 5000,
					model: "models/bots/heavy_boss/bot_heavy_boss.mdl",
					scale: 1.75,
				},
				slot: 0,
				source: "giant",
				tier: "mythic",
				title: "Giant Heavy's Minigun",
			},
		});
		expect((await detailsOfSerial(serial, null))?.weapon).toMatchObject({
			held: [{ text: "+20% faster move speed on wearer", tone: "good" }],
			tier: "mythic",
		});
	});

	test("an awarded title cannot be deleted, another title can (#2019)", async () => {
		const owner = await makePlayer("Owner");
		const deleteUse = async (fields: { titleKey?: string }) => {
			const item = await makeStoreItem({ ...fields, type: "Player Title" });
			const { serial } = await giveCopy(owner, item._id);
			return use(await detailsOfSerial(serial, null), "delete");
		};
		expect(await deleteUse({ titleKey: "contributor.5" })).toEqual({
			allowed: false,
			kind: "delete",
			note: "Awarded titles can't be deleted.",
		});
		expect(await deleteUse({})).toEqual({
			allowed: true,
			kind: "delete",
			note: null,
		});
	});

	test("says nothing about a wrapped present", async () => {
		const { serial, set, viewer } = await setUp();
		await set({ wrap: { at: new Date(), by: null, self: false } });
		expect(await detailsOfSerial(serial, viewer)).toBeNull();
	});

	test("has no uses once the copy is gone", async () => {
		const { serial } = await setUp();
		await InventoryItemModel.deleteOne({ serial });
		expect((await detailsOfSerial(serial, null))?.uses).toEqual([]);
	});

	test("is undefined for a serial that does not exist", async () => {
		expect(await detailsOfSerial(UNKNOWN_SERIAL, null)).toBeUndefined();
	});

	test("comes with the item page's history too", async () => {
		const { serial, viewer } = await setUp();
		const history = await getItemHistory(serial, viewer, { limit: 20 });
		expect(history?.details).toEqual(
			(await detailsOfSerial(serial, viewer)) ?? null
		);
	});
});

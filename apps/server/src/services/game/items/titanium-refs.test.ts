// Regression of "Broken Inspect Items (Titanium) / Broken Equip Item": a
// Titanium variant granted on the site (grantTitanium) is a new StoreItem
// with no legacy id, so the game knows it only by its 24 hex `_id`. These
// tests run that item through every server path the plugins and the site
// use: preview by ref (titan-items `/preview`, the site's Preview button),
// the inventory detail (in-game inspect), equip from the game and from the
// site, and the loadout / inventory sections the plugins read refs from.
// The plugin side of the same bug is pinned in scripts/game/item-refs.test.ts.
//
// Run: bun test src/services/game/items/titanium-refs.test.ts
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { mongoose, ProfileModel, StoreItemModel } from "@hype/db";
import {
	InventoryItemDetailSchema,
	InventoryItemRef,
	InventorySectionSchema,
	ItemDefSchema,
	LoadoutSectionSchema,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { equipItem, grantTitanium, inspectItem } from "../../inventory";
import { clearGameDb, setupGameTests } from "../testing/setup";
import type { SimServer } from "../testing/sim";
import { createSimServer } from "../testing/sim";

const A = "76561198000004321";
const HEX_REF = /^[a-f0-9]{24}$/u;

let app: App;

beforeAll(async () => {
	app = await setupGameTests(["GameLoadoutRoll", "LoadoutSlot"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

async function joined(sim: SimServer) {
	sim.connect(A);
	await sim.flush();
	const profile = await ProfileModel.findOne({ steamId: A }).lean();
	if (!profile) {
		throw new Error("profile missing");
	}
	return { steamId: A, userId: profile.userId };
}

const STAFF = {
	name: "Staff",
	steamId: "76561198000000009",
	userId: new mongoose.Types.ObjectId(),
};

/** The Titanium variant of a legacy base item, granted to `owner`. */
async function titanium(
	owner: { steamId: string; userId: unknown },
	base: { function: string; name: string; type: string }
) {
	const legacy = await StoreItemModel.create({
		legacyId: 4242,
		price: 500,
		quality: "Rare",
		...base,
	});
	const grant = await grantTitanium(
		STAFF,
		owner as { steamId: string; userId: mongoose.Types.ObjectId },
		legacy._id
	);
	const variant = await StoreItemModel.findOne({
		name: base.name,
		quality: "Titanium",
	}).lean();
	if (!variant) {
		throw new Error("variant missing");
	}
	return { grant, legacy, ref: String(variant._id), variant };
}

async function get(sim: SimServer, path: string) {
	const res = await sim.request("GET", path);
	const text = await res.text();
	return { body: text ? JSON.parse(text) : null, status: res.status };
}

interface Snap {
	body: Record<string, unknown> | null;
}
const sectionOf = (snap: Snap, name: string): unknown =>
	(snap.body?.sections as Record<string, unknown> | undefined)?.[name];

describe("Titanium items (24 hex item refs)", () => {
	test("a granted Titanium variant has no legacy id, so its ref is the 24 hex _id", async () => {
		const sim = await createSimServer(app);
		const owner = await joined(sim);
		const { ref, variant } = await titanium(owner, {
			function: "materials/trail.vmt",
			name: "Fire Trail",
			type: "Trail",
		});
		expect(variant.legacyId ?? null).toBeNull();
		expect(ref).toMatch(HEX_REF);
		expect(InventoryItemRef.safeParse(ref).success).toBe(true);
	});

	test("preview and in-game inspect find it by that ref", async () => {
		const sim = await createSimServer(app);
		const owner = await joined(sim);
		const { grant, ref } = await titanium(owner, {
			function: "materials/trail.vmt",
			name: "Fire Trail",
			type: "Trail",
		});

		const def = await get(sim, `/items/${ref}`);
		expect(def.status).toBe(200);
		expect(ItemDefSchema.parse(def.body)).toMatchObject({
			name: "Fire Trail",
			quality: "Titanium",
			type: "Trail",
		});
		expect(ItemDefSchema.parse(def.body).itemRef).toBe(ref);

		const detail = await get(
			sim,
			`/players/${A}/inventory/${grant.inventoryId}`
		);
		expect(detail.status).toBe(200);
		expect(InventoryItemDetailSchema.parse(detail.body)).toMatchObject({
			equipSlots: ["trail"],
			itemRef: ref,
			quality: "Titanium",
		});
	});

	test("equip from the game puts the 24 hex ref in the loadout section", async () => {
		const sim = await createSimServer(app);
		const owner = await joined(sim);
		const { grant, ref } = await titanium(owner, {
			function: "materials/trail.vmt",
			name: "Fire Trail",
			type: "Trail",
		});
		const row = sim.emit("items.equip", A, { inventoryId: grant.inventoryId });
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(row.seq))).toMatchObject({
			result: { itemRef: ref, slot: "trail" },
			status: "applied",
		});
		const snap = await sim.snapshot(A, { sections: ["loadout"] });
		const loadout = LoadoutSectionSchema.parse(sectionOf(snap, "loadout"));
		expect(loadout.slots.trail).toMatchObject({ itemRef: ref });
	});

	test("equip from the site works and the game sees it", async () => {
		const sim = await createSimServer(app);
		const owner = await joined(sim);
		const { grant, ref } = await titanium(owner, {
			function: "00FF00",
			name: "Green Dye",
			type: "Chat Dye",
		});
		const inspect = await inspectItem(grant.inventoryId);
		expect(inspect?.actions.equipSlots.map((s) => s.slot)).toEqual([5]);
		const slot = await equipItem(owner, grant.inventoryId, 0, 5);
		expect(slot.item.quality).toBe("Titanium");
		const snap = await sim.snapshot(A, { sections: ["loadout"] });
		const loadout = LoadoutSectionSchema.parse(sectionOf(snap, "loadout"));
		expect(loadout.slots.chatdye).toMatchObject({ itemRef: ref });
	});

	test("a Titanium consumable is counted under its 24 hex ref", async () => {
		const sim = await createSimServer(app);
		const owner = await joined(sim);
		const { ref } = await titanium(owner, {
			function: "Heal",
			name: "Potion",
			type: "Consumable",
		});
		const snap = await sim.snapshot(A, { sections: ["inventory"] });
		const inv = InventorySectionSchema.parse(sectionOf(snap, "inventory"));
		expect(inv.consumables).toEqual({ [ref]: 1 });
	});
});

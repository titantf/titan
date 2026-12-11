// The name tag slot after the name in game (`nametagpost`, slot 60): it is in
// the loadout section, a tag equipped into one name slot leaves the other, and
// "random" name tag slots never show the tag the other slot shows.
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/services/game/items/name-tags.test.ts
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { NAME_TAG_SLOT } from "@hype/contracts/name-tags";
import {
	InventoryItemModel,
	LoadoutSlotModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import type { EventResult } from "@hype/game-contract";
import { LoadoutSectionSchema } from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import type { SimServer } from "../testing/sim";
import { createSimServer } from "../testing/sim";

const A = "76561198000004321";

let app: App;
let legacyCounter = 7000;

beforeAll(async () => {
	app = await setupGameTests(["GameLoadoutRoll", "LoadoutSlot"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

async function tag(name: string, fn: string) {
	legacyCounter += 1;
	return await StoreItemModel.create({
		function: fn,
		legacyId: legacyCounter,
		name,
		price: 0,
		quality: "Rare",
		type: "Name Tag",
	});
}

async function give(
	itemId: Awaited<ReturnType<typeof tag>>["_id"],
	favourite = false
) {
	const p = await ProfileModel.findOne({ steamId: A }).lean();
	const row = await InventoryItemModel.create({
		favourite,
		itemId,
		steamId: A,
		userId: p?.userId,
	});
	return String(row._id);
}

async function run(
	sim: SimServer,
	type: string,
	payload: Record<string, unknown>
): Promise<EventResult | undefined> {
	const row = sim.emit(type, A, payload);
	const { results } = await sim.flush();
	return results.get(sim.eventId(row.seq));
}

async function loadout(sim: SimServer) {
	const snap = await sim.snapshot(A, { sections: ["loadout"] });
	const sections = snap.body?.sections as Record<string, unknown> | undefined;
	return LoadoutSectionSchema.parse(sections?.loadout);
}

async function joined() {
	const sim = await createSimServer(app);
	sim.connect(A);
	await sim.flush();
	return sim;
}

describe("name tag slot after the name", () => {
	test("is in the loadout section, and a tag equipped there leaves the front slot", async () => {
		const sim = await joined();
		const sir = await tag("Name Tag: Sir", "e7b53b");
		const id = await give(sir._id);

		expect(
			await run(sim, "items.equip", { inventoryId: id, slot: "nametag" })
		).toMatchObject({ result: { slot: "nametag" }, status: "applied" });
		expect(
			await run(sim, "items.equip", { inventoryId: id, slot: "nametagpost" })
		).toMatchObject({
			result: { function: "e7b53b", slot: "nametagpost" },
			status: "applied",
		});
		const rows = await LoadoutSlotModel.find({}).lean();
		expect(rows.map((r) => r.slot)).toEqual([NAME_TAG_SLOT.back]);

		const section = await loadout(sim);
		expect(Object.keys(section.slots)).toEqual(["nametagpost"]);
		expect(section.slots.nametagpost).toMatchObject({
			function: "e7b53b",
			name: "Name Tag: Sir",
			random: false,
		});
	});

	test("a random name tag slot never rolls the tag the other slot holds", async () => {
		const sim = await joined();
		const sir = await tag("Name Tag: Sir", "e7b53b");
		const dust = await tag("Name Tag: *of Dustbowl", "cf7336");
		await give(sir._id, true);
		const dustId = await give(dust._id, true);

		await run(sim, "items.equip", { inventoryId: dustId, slot: "nametagpost" });
		await run(sim, "items.equip", { random: true, slot: "nametag" });
		for (let i = 0; i < 6; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: each reroll is one event
			const reroll = await run(sim, "items.loadout.reroll", {});
			expect(
				(reroll?.result as { rolled: Record<string, string> } | undefined)
					?.rolled.nametag
			).toBe(String(sir.legacyId));
		}
	});

	test("equipping the tag a random partner shows rolls the partner again", async () => {
		const sim = await joined();
		const sir = await tag("Name Tag: Sir", "e7b53b");
		const dust = await tag("Name Tag: *of Dustbowl", "cf7336");
		const ids = new Map([
			[String(sir.legacyId), await give(sir._id, true)],
			[String(dust.legacyId), await give(dust._id, true)],
		]);

		const random = await run(sim, "items.equip", {
			random: true,
			slot: "nametag",
		});
		const shown =
			(random?.result as { itemRef: string } | undefined)?.itemRef ?? "";
		const other =
			shown === String(sir.legacyId)
				? String(dust.legacyId)
				: String(sir.legacyId);

		await run(sim, "items.equip", {
			inventoryId: ids.get(shown),
			slot: "nametagpost",
		});
		const section = await loadout(sim);
		expect(section.slots.nametagpost?.itemRef).toBe(shown);
		expect(section.slots.nametag).toMatchObject({
			itemRef: other,
			random: true,
		});
	});
});

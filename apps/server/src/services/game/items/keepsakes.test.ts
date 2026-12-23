// Badges and medals can never be deleted (#1469): the in-game path of the rule
// in services/inventory/items.ts deleteItem. The site path is covered in
// services/inventory/inventory-lifecycle.test.ts.
import { beforeAll, beforeEach, expect, test } from "bun:test";

import { InventoryItemModel, ProfileModel, StoreItemModel } from "@hype/db";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";

const PLAYER = "76561198000004321";

let app: App;

beforeAll(async () => {
	app = await setupGameTests();
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

test.each(["Badge", "Medal"])(
	"items.delete refuses a %s and the player keeps it",
	async (type) => {
		const sim = await createSimServer(app);
		sim.connect(PLAYER);
		await sim.flush();
		const profile = await ProfileModel.findOne({ steamId: PLAYER }).lean();
		const item = await StoreItemModel.create({
			function: "",
			legacyId: 5001,
			name: `Kept ${type}`,
			price: 0,
			quality: "Rare",
			type,
		});
		const row = await InventoryItemModel.create({
			itemId: item._id,
			steamId: PLAYER,
			userId: profile?.userId,
		});

		const event = sim.emit("items.delete", PLAYER, {
			inventoryId: String(row._id),
		});
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(event.seq))).toMatchObject({
			code: "NOT_DELETABLE",
			status: "rejected",
		});
		expect(await InventoryItemModel.countDocuments({ _id: row._id })).toBe(1);
	}
);

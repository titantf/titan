// The wear an inventory read sends with a weapon kept from an MvM robot or
// giant (#1599): single copies carry it in the list and the inspect view;
// grouped rows, a Legend's weapon and every other item have none.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	InventoryItemModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";

import { clearTestDatabase, SERVER_TEST_DB_URL } from "../../testing/db";
import type { InventoryMode } from "./catalog";
import { inspectItem, listInventory } from "./queries";
import { grantItems } from "./testing";

const userId = new mongoose.Types.ObjectId();
const wrapperId = new mongoose.Types.ObjectId();
const viewer = { id: String(userId) };
let rowId = "";

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await Promise.all(
		[StoreItemModel, InventoryItemModel, ProfileModel].map((m) =>
			m.createCollection().then(() => m.syncIndexes())
		)
	);
	const steamId = "76561197960265732";
	await ProfileModel.create({ steamId, userId });
	const item = await StoreItemModel.create({
		name: "Giant Heavy's Minigun",
		quality: "Epic",
		type: "Custom Weapon",
	});
	const [id] = await grantItems({ steamId, userId }, item._id);
	rowId = String(id);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

beforeEach(async () => {
	await InventoryItemModel.updateOne(
		{ _id: rowId },
		{ $unset: { weapon: 1, wrap: 1 } }
	);
});

const setWeapon = (fields: Record<string, unknown>) =>
	InventoryItemModel.updateOne(
		{ _id: rowId },
		{
			$set: {
				weapon: {
					attrs: [],
					classType: 6,
					defindex: 15,
					entityClass: "tf_weapon_minigun",
					slot: 0,
					source: "giant",
					title: "Giant Heavy's Minigun",
					...fields,
				},
			},
		}
	);

const listed = async (mode: InventoryMode) => {
	const input = { limit: 20, mode, order: 3, page: 1 };
	return (await listInventory(userId, input, viewer)).items[0];
};
const inspected = async () => (await inspectItem(rowId, viewer))?.item;

describe("the wear of a copy", () => {
	test("the list and the inspect view send it, grouped rows do not", async () => {
		await setWeapon({ durability: 450, maxDurability: 900 });
		const wear = { left: 450, max: 900, name: "Field-Tested", percent: 50 };
		expect((await listed("inspect"))?.wear).toEqual(wear);
		expect((await inspected())?.wear).toEqual(wear);
		expect((await listed("group"))?.wear).toBeUndefined();
	});

	test("a robot's weapon without numbers is full", async () => {
		await setWeapon({ source: "robot" });
		expect((await listed("inspect"))?.wear).toEqual({
			left: 400,
			max: 400,
			name: "Factory New",
			percent: 100,
		});
	});

	test("a Legend's weapon and other items have none", async () => {
		expect((await listed("inspect"))?.wear).toBeUndefined();
		expect((await inspected())?.wear).toBeNull();
		await setWeapon({ source: "legend" });
		expect((await listed("inspect"))?.wear).toBeUndefined();
		expect((await inspected())?.wear).toBeNull();
	});

	test("a present does not tell what is inside", async () => {
		await setWeapon({});
		await InventoryItemModel.updateOne(
			{ _id: rowId },
			{ $set: { wrap: { at: new Date(), by: wrapperId } } }
		);
		expect((await listed("inspect"))?.wear).toBeUndefined();
		expect((await inspected())?.wear).toBeNull();
	});
});

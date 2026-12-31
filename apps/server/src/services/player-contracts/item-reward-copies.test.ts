// Which copies an item reward takes from its author (#1496): the plain, free
// ones. A copy with something of its own, in an open trade or on hold stays,
// also when it is the oldest.
import "./player-jobs-on.testing";
import {
	beforeAll,
	beforeEach,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import {
	BankItemModel,
	InventoryItemModel,
	type mongoose,
	StoreItemModel,
	TradePostModel,
} from "@hype/db";

import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { createPlayerContract } from "./create";
import { rewardItemsFor } from "./items";
import { DAY, design, makeProfile, seedLaw } from "./test-helpers";

setDefaultTimeout(60_000);

type Id = mongoose.Types.ObjectId;

beforeAll(async () => {
	await setupGameTests([
		"BankItem",
		"InventoryItem",
		"PlayerContract",
		"PlayerContractAuthor",
		"StoreItem",
		"TradePost",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await seedLaw();
});

async function storeItem(): Promise<Id> {
	const [item] = await StoreItemModel.create([
		{ name: "Party Hat", quality: "Rare", type: "Miscellaneous" },
	]);
	return item?._id as Id;
}

const give = (userId: Id, itemId: Id, n: number, fields: object = {}) =>
	InventoryItemModel.insertMany(
		Array.from({ length: n }, () => ({ itemId, userId, ...fields }))
	);

/** What the reward picker says the player can give. */
const available = async (userId: Id) =>
	(await rewardItemsFor(String(userId), "party", null)).items.map(
		(item) => item.available
	);

/** A contract that pays one copy to each of 3 players. */
const post = (userId: Id, itemId: Id) =>
	createPlayerContract(
		String(userId),
		design({
			itemRewards: [{ itemId: String(itemId), quantity: 1 }],
			slots: 3,
		})
	);

test("a copy with something of its own stays, also when it is the oldest (#6289)", async () => {
	const { userId } = await makeProfile({ credits: 100_000 });
	const itemId = await storeItem();
	const at = new Date();
	const own = [
		{ paint: { at, key: "pink", spec: "#ff69b4" } },
		{ customName: { at, text: "Old Faithful" } },
		{ customText: { at, text: "From the first day" } },
		{ strange: { at, kills: 12 } },
		{ titleSize: { at, percent: 150 } },
		{ styles: ["level"] },
	];
	for (const fields of own) {
		// biome-ignore lint/performance/noAwaitInLoops: the oldest copies first
		await give(userId, itemId, 1, fields);
	}
	const kept = await InventoryItemModel.distinct("_id", { userId });
	await give(userId, itemId, 1);
	await give(userId, itemId, 1, { quantity: 2 });
	expect(await available(userId)).toEqual([3]);
	await post(userId, itemId);
	expect(await BankItemModel.countDocuments({ locked: true })).toBe(3);
	const left = await InventoryItemModel.find({
		quantity: { $not: { $lt: 1 } },
		userId,
	}).lean();
	expect(left.map((row) => String(row._id)).sort()).toEqual(
		kept.map(String).sort()
	);
});

test("a copy in an open trade or on hold stays, and the others are given (#6289, #6290)", async () => {
	const { userId } = await makeProfile({ credits: 100_000 });
	const itemId = await storeItem();
	await give(userId, itemId, 1);
	const posted = await InventoryItemModel.findOne({ userId }).lean();
	await TradePostModel.create({
		code: "contract",
		expiresAt: new Date(Date.now() + DAY),
		has: [{ inventoryItemId: posted?._id, itemId }],
		slot: 0,
		status: "open",
		steamId: "76561198000004321",
		userId,
	});
	const [bought] = await give(userId, itemId, 1, {
		heldUntil: new Date(Date.now() + DAY),
	});
	await give(userId, itemId, 3);
	expect(await available(userId)).toEqual([3]);
	await post(userId, itemId);
	await expect(post(userId, itemId)).rejects.toMatchObject({
		code: "REWARD_ITEMS_SHORT",
	});
	const left = await InventoryItemModel.distinct("_id", { userId });
	expect(left.map(String).sort()).toEqual(
		[posted?._id, bought?._id].map(String).sort()
	);
});

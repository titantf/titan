// Which spare copy "Give yours" takes (#5112): a plain one, never the painted
// or renamed copy beside it. Requires the local replica set.
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import {
	createDb,
	InventoryItemModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { mineFor, spareOf } from "./spare";

const PAINT = { at: new Date(), key: "custom", spec: "FF0000" };
const steamId = "76561198520000001";
const userId = new mongoose.Types.ObjectId();

beforeAll(async () => {
	await createDb({ DATABASE_URL: SERVER_TEST_DB_URL, NODE_ENV: "test" });
	await resetTestDatabase();
}, 60_000);

beforeEach(async () => {
	await clearTestDatabase();
	await ProfileModel.create({ name: "giver", steamId, userId });
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

/** A new item with one copy for each of `copies`; the spare of it. */
async function spareWith(copies: Record<string, unknown>[]) {
	const item = await StoreItemModel.create({
		name: "Wished Hat",
		price: 1000,
		quality: "Rare",
	});
	const ids: string[] = [];
	for (const fields of copies) {
		// biome-ignore lint/performance/noAwaitInLoops: the last one is the newest
		const row = await InventoryItemModel.create({
			itemId: item._id,
			steamId,
			userId,
			...fields,
		});
		ids.push(String(row._id));
	}
	const spares = await spareOf(String(userId), [item._id]);
	return { ids, spare: spares.get(String(item._id)) };
}

test("gives the plain copy, also when a painted one is newer", async () => {
	const { ids, spare } = await spareWith([
		{},
		{ paint: PAINT },
		{ customName: { at: new Date(), text: "Old Friend" } },
	]);
	expect(spare).toEqual({
		copies: 3,
		copyId: String(ids[0]),
		gift: true,
		trade: true,
	});
});

test("a copy with something of its own is only for a trade", async () => {
	const { ids, spare } = await spareWith([{ paint: PAINT }]);
	expect(spare).toEqual({
		copies: 1,
		copyId: String(ids[0]),
		gift: false,
		trade: true,
	});
	expect(mineFor(spare, { gifts: true, trades: true })).toMatchObject({
		canGive: false,
		canTrade: true,
	});
	expect(mineFor(spare, { gifts: true, trades: false })).toBeNull();
});

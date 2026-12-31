// The pool of a random pick: read once per transaction, apart for each filter.
import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";

import { mongoose, StoreItemModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { pickRandomItem } from "./items";
import { poolIds } from "./pool-ids";

const DB_URL = process.env.INVENTORY_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;

/** More than the 101 rows of a first answer. */
const COMMONS = 150;

const NOTHING = /^Nothing$/;
const REFUND = /^Item_Refund$/;

beforeAll(async () => {
	await mongoose.connect(DB_URL, { autoIndex: false });
	await resetTestDatabase();
	await StoreItemModel.createCollection();
	await StoreItemModel.insertMany([
		...Array.from({ length: COMMONS }, (_, i) => ({
			function: i === 0 ? "Item_Refund" : "Trail_Test",
			name: `Common ${i}`,
			price: 100,
			quality: "Common",
			type: "Trail",
		})),
		{ name: "Rare", price: 100, quality: "Rare", type: "Trail" },
		{
			name: "Retired",
			price: 100,
			quality: "Rare",
			retiredAt: new Date(),
			type: "Trail",
		},
	]);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("poolIds", () => {
	test("picks of one pool in one transaction read it once", async () => {
		const find = spyOn(StoreItemModel, "find");
		try {
			await withTransaction(async (session) => {
				find.mockClear();
				for (let i = 0; i < 5; i += 1) {
					// biome-ignore lint/performance/noAwaitInLoops: one transaction runs one query at a time
					const item = await pickRandomItem({ quality: "Common" }, session);
					expect(item?.quality).toBe("Common");
				}
				expect(find).toHaveBeenCalledTimes(1);
				const rare = await pickRandomItem({ quality: "Rare" }, session);
				expect(rare?.name).toBe("Rare");
				expect(find).toHaveBeenCalledTimes(2);
			});
		} finally {
			find.mockRestore();
		}
	});

	test("a read that fails is read again on the next try (#5170)", async () => {
		const fault = Object.assign(new Error("connection lost"), {
			errorLabels: ["TransientTransactionError"],
		});
		const find = spyOn(StoreItemModel, "find").mockImplementationOnce(() => {
			throw fault;
		});
		let tries = 0;
		try {
			const item = await withTransaction((session) => {
				tries += 1;
				return pickRandomItem({ quality: "Common" }, session);
			});
			expect(item?.quality).toBe("Common");
			expect(tries).toBe(2);
		} finally {
			find.mockRestore();
		}
	});

	test("the whole pool is in it, and filters that differ in a pattern stay apart", async () => {
		await withTransaction(async (session) => {
			const without = (pattern: RegExp) =>
				poolIds({ function: { $not: pattern }, quality: "Common" }, session);
			expect(await without(NOTHING)).toHaveLength(COMMONS);
			expect(await without(REFUND)).toHaveLength(COMMONS - 1);
		});
	});

	test("a new transaction sees an item that was retired since", async () => {
		const pick = () =>
			withTransaction((session) =>
				pickRandomItem({ quality: "Sacred" }, session)
			);
		const item = await StoreItemModel.create({
			name: "Sacred",
			price: 100,
			quality: "Sacred",
			type: "Trail",
		});
		expect((await pick())?.name).toBe("Sacred");
		await StoreItemModel.updateOne(
			{ _id: item._id },
			{ $set: { retiredAt: new Date() } }
		);
		expect(await pick()).toBeNull();
	});
});

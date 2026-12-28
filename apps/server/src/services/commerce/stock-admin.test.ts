// Staff set the stock of the exchange (#4259).
import { beforeEach, describe, expect, test } from "bun:test";
import { mongoose, ServerLogModel, StockModel } from "@hype/db";

import { getStock } from "./exchange";
import { setStock } from "./stock-admin";
import { setupTestDb } from "./test-helpers";

setupTestDb("stock-admin");

beforeEach(async () => {
	await StockModel.deleteMany({});
});

const staff = () => ({ id: new mongoose.Types.ObjectId(), name: "admin" });
/** What an order does to the stock while staff have the page open. */
const sell = (quantity: number) =>
	StockModel.updateOne({ type: "key" }, { $inc: { quantity: -quantity } });

describe("setStock", () => {
	test("sets price and quantity, also of a type that has no row yet", async () => {
		const both = { priceCents: 250, quantity: 4 };
		expect(await setStock("key", both, undefined, 0)).toEqual({
			key: { priceCents: 250, quantity: 4 },
			refined: { priceCents: 0, quantity: 0 },
		});
		const { key } = await setStock("key", { quantity: 1 }, undefined, 4);
		expect(key).toEqual({ priceCents: 250, quantity: 1 });
	});

	test("a price change leaves the quantity alone", async () => {
		await StockModel.create({ priceCents: 200, quantity: 50, type: "key" });
		await sell(2);
		const { key } = await setStock("key", { priceCents: 230 }, staff());
		expect(key).toEqual({ priceCents: 230, quantity: 48 });
	});

	test("a quantity on old numbers is refused, and nothing is saved", async () => {
		await StockModel.create({ priceCents: 200, quantity: 50, type: "key" });
		await sell(2);
		const actor = staff();
		const patch = { priceCents: 230, quantity: 60 };
		await expect(setStock("key", patch, actor, 50)).rejects.toMatchObject({
			code: "STOCK_CHANGED",
			message: expect.stringContaining("There are 48 in stock now, not 50."),
			status: 409,
		});
		expect((await getStock()).key).toEqual({ priceCents: 200, quantity: 48 });
		expect(await ServerLogModel.countDocuments({ actorId: actor.id })).toBe(0);

		const { key } = await setStock("key", patch, actor, 48);
		expect(key).toEqual({ priceCents: 230, quantity: 60 });
		const log = await ServerLogModel.findOne({ actorId: actor.id }).lean();
		expect(log?.message).toContain("priceCents 200 → 230, quantity 48 → 60");
	});
});

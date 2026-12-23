// The Titan+ card price on /plus: read from the Polar product, remembered, and
// kept while Polar does not answer.
import { describe, expect, test } from "bun:test";

import { type CardPlan, createCardPlanReader, planOf } from "./card-plan";

type Product = Parameters<typeof planOf>[0];

const MONTHLY: CardPlan = {
	amountCents: 239,
	currency: "USD",
	interval: "month",
	intervalCount: 1,
};

const product = (fields: Record<string, unknown> = {}) =>
	({
		is_archived: false,
		prices: [
			{
				amount_type: "fixed",
				is_archived: false,
				price_amount: 239,
				price_currency: "usd",
			},
		],
		recurring_interval: "month",
		recurring_interval_count: 1,
		...fields,
	}) as unknown as Product;

describe("planOf", () => {
	test("the fixed monthly price, US dollars before other currencies", () => {
		expect(planOf(product())).toEqual(MONTHLY);
		const fixed = { amount_type: "fixed", is_archived: false };
		expect(
			planOf(
				product({
					prices: [
						{
							...fixed,
							is_archived: true,
							price_amount: 199,
							price_currency: "usd",
						},
						{ ...fixed, price_amount: 219, price_currency: "eur" },
						{ ...fixed, price_amount: 239, price_currency: "usd" },
					],
				})
			)
		).toEqual(MONTHLY);
	});

	test("no price for an archived, one-time or free product", () => {
		expect(planOf(product({ is_archived: true }))).toBeNull();
		expect(planOf(product({ recurring_interval: null }))).toBeNull();
		expect(
			planOf(product({ prices: [{ amount_type: "free", is_archived: false }] }))
		).toBeNull();
	});
});

describe("createCardPlanReader", () => {
	test("asks Polar once, then again after ten minutes", async () => {
		let clock = 1000;
		let reads = 0;
		const read = createCardPlanReader(
			() => {
				reads += 1;
				return Promise.resolve({ ...MONTHLY, amountCents: 238 + reads });
			},
			() => clock
		);
		const [a, b] = await Promise.all([read("prod"), read("prod")]);
		expect(a).toEqual(MONTHLY);
		expect(b).toEqual(MONTHLY);
		await read("prod");
		expect(reads).toBe(1);
		clock += 11 * 60_000;
		// The known price answers at once; the new one is there for the next view.
		expect((await read("prod"))?.amountCents).toBe(239);
		await Promise.resolve();
		expect((await read("prod"))?.amountCents).toBe(240);
		expect(reads).toBe(2);
	});

	test("keeps the last price when Polar fails, and never fails itself", async () => {
		let clock = 1000;
		const down = () => Promise.reject(new Error("down"));
		let answer: () => Promise<typeof MONTHLY> = down;
		const read = createCardPlanReader(
			() => answer(),
			() => clock
		);
		expect(await read("prod")).toBeNull();
		answer = () => Promise.resolve(MONTHLY);
		clock += 2 * 60_000;
		expect(await read("prod")).toEqual(MONTHLY);
		answer = down;
		clock += 11 * 60_000;
		expect(await read("prod")).toEqual(MONTHLY);
		await Promise.resolve();
		expect(await read("prod")).toEqual(MONTHLY);
	});

	test("card payments off: nothing is asked", async () => {
		const read = createCardPlanReader(() => {
			throw new Error("asked Polar");
		});
		expect(await read(undefined)).toBeNull();
	});
});

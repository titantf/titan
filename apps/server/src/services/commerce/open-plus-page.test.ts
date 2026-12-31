// One open Titan+ payment page per player (#5890): a second start goes back to
// the page that is still open, also when both start at the same moment, and
// nobody is locked out when that page is gone or Polar does not answer.
import { describe, expect, test } from "bun:test";
import { CheckoutIntentModel, mongoose } from "@hype/db";

import { startCheckout } from "./checkout";
import type { PolarCheckoutPage } from "./open-plus-page";
import { linkCheckout } from "./payment-outcome";
import { makeUser, setupTestDb } from "./test-helpers";

setupTestDb("open_plus_page");

const IDS = { gems: "prod_gems", titanPlus: "prod_plus" };
const HOUR_MS = 3_600_000;

/** Fake Polar that keeps the pages it made; `meet` start calls wait for each other. */
function fakePolar(meet = 1) {
	const pages = new Map<string, PolarCheckoutPage>();
	const together = Promise.withResolvers<void>();
	const create = async ({ products }: { products: [string] }) => {
		const id = `co_${new mongoose.Types.ObjectId().toHexString()}`;
		const url = `https://polar.test/${id}`;
		pages.set(id, {
			expiresAt: new Date(Date.now() + 24 * HOUR_MS),
			productId: products[0],
			status: "open",
			url,
		});
		if (pages.size >= meet) {
			together.resolve();
		}
		await together.promise;
		return { id, url };
	};
	const get = (id: string) => {
		const page = pages.get(id);
		return page ? Promise.resolve(page) : Promise.reject(new Error("gone"));
	};
	/** Changes every page made so far. */
	const change = (fields: Partial<PolarCheckoutPage>) => {
		for (const [id, page] of pages) {
			pages.set(id, { ...page, ...fields });
		}
	};
	return { change, create, get, pages };
}

type FakePolar = ReturnType<typeof fakePolar>;

const start = (
	userId: string,
	polar: FakePolar,
	get: FakePolar["get"] = polar.get,
	ids = IDS
) => startCheckout({ slug: "titan-plus", userId }, ids, polar.create, get);

const newUser = async () => String(await makeUser());

const intentsOf = (userId: string) => CheckoutIntentModel.find({ userId });

describe("a second start of a Titan+ payment", () => {
	test("goes back to the page that is still open", async () => {
		const userId = await newUser();
		const polar = fakePolar();
		const first = await start(userId, polar);
		expect(await start(userId, polar)).toEqual(first);
		expect(polar.pages.size).toBe(1);
		expect(await intentsOf(userId)).toHaveLength(1);
	});

	test("goes back to a page whose payment is running", async () => {
		const userId = await newUser();
		const polar = fakePolar();
		const first = await start(userId, polar);
		polar.change({ status: "confirmed" });
		expect(await start(userId, polar)).toEqual(first);
	});

	test("at the same moment as the first gets the same page", async () => {
		const userId = await newUser();
		const polar = fakePolar(2);
		const [a, b] = await Promise.all([
			start(userId, polar),
			start(userId, polar),
		]);
		// Both had asked for a page before either was noted.
		expect(polar.pages.size).toBe(2);
		expect(a).toEqual(b);
		const intents = await intentsOf(userId);
		expect(intents).toHaveLength(1);
		expect(a.url).toEndWith(intents[0]?.polarCheckoutId ?? "none");
	});

	test("is refused while a payment is on its way to us", async () => {
		const userId = await newUser();
		const polar = fakePolar();
		await start(userId, polar);
		polar.change({ status: "succeeded" });
		await expect(start(userId, polar)).rejects.toMatchObject({
			code: "PLUS_PAYMENT_ARRIVING",
			status: 409,
		});
		expect(polar.pages.size).toBe(1);
		// Arrived: from here on the subscription itself decides.
		const [intent] = await intentsOf(userId);
		await linkCheckout(
			intent?.polarCheckoutId ?? "",
			userId,
			new mongoose.Types.ObjectId()
		);
		await start(userId, polar);
		expect(polar.pages.size).toBe(2);
	});
});

describe("a new page is made", () => {
	const gone: [string, Partial<PolarCheckoutPage>][] = [
		["expired", { status: "expired" }],
		["failed", { status: "failed" }],
		["past its time", { expiresAt: new Date(Date.now() - 1000) }],
		["for a product no longer sold", { productId: "prod_old" }],
	];
	test.each(gone)("when the old one is %s", async (_name, fields) => {
		const userId = await newUser();
		const polar = fakePolar();
		const first = await start(userId, polar);
		polar.change(fields);
		const second = await start(userId, polar);
		expect(second.url).not.toBe(first.url);
		expect(await intentsOf(userId)).toHaveLength(2);
	});

	test("when Polar does not answer for the old one", async () => {
		const userId = await newUser();
		const polar = fakePolar();
		const first = await start(userId, polar);
		const second = await start(userId, polar, () =>
			Promise.reject(new Error("timeout"))
		);
		expect(second.url).not.toBe(first.url);
		expect(await intentsOf(userId)).toHaveLength(2);
	});

	test("for another player and for other products", async () => {
		const [userId, other] = [await newUser(), await newUser()];
		const polar = fakePolar();
		await start(userId, polar);
		await start(other, polar);
		for (let i = 0; i < 2; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one gem pack after the other
			await startCheckout(
				{ slug: "gem-pack", userId },
				IDS,
				polar.create,
				polar.get
			);
		}
		expect(polar.pages.size).toBe(4);
	});
});

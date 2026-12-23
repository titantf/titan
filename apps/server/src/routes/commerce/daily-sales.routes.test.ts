// HTTP-level checks of the daily shop deals: the public row, the staff routes
// and their role gate, and the price check of a buy.
import { describe, expect, test } from "bun:test";

import {
	DAILY_SALE_DEFAULTS,
	type DailySales,
	type DailySalesAdmin,
	dailySalesAdminSchema,
	dailySalesSchema,
} from "@hype/contracts/daily-sales";

import {
	as,
	errorCode,
	player,
	send,
} from "../../services/commerce/supply/supply-http-harness";
import { makeItem, setupTestDb } from "../../services/commerce/test-helpers";

setupTestDb("daily-sales-routes");

const PUBLIC_MAX_AGE = /^public, max-age=\d+$/;
const ADMIN = "/admin/daily-sales";
const STAFF_ROUTES: [string, string, unknown?][] = [
	["GET", ADMIN],
	["PUT", `${ADMIN}/settings`, DAILY_SALE_DEFAULTS],
	["POST", `${ADMIN}/reroll`],
	["PUT", `${ADMIN}/plans/2031-05-01`, { pins: [], skips: [] }],
	["GET", `${ADMIN}/items?q=hat`],
];

describe("staff routes", () => {
	test("signed out → 401, player, mod and admin → 403", async () => {
		for (const [method, path, body] of STAFF_ROUTES) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			expect((await send(method, path, null, body)).status).toBe(401);
			expect((await send(method, path, as("user"), body)).status).toBe(403);
			expect((await send(method, path, as("mod"), body)).status).toBe(403);
			expect((await send(method, path, as("admin"), body)).status).toBe(403);
		}
	});

	test("a range the wrong way round → 400", async () => {
		const res = await send("PUT", `${ADMIN}/settings`, as("root"), {
			...DAILY_SALE_DEFAULTS,
			maxPercent: 15,
			minPercent: 25,
		});
		expect(res.status).toBe(400);
	});

	test("more than 40% off → 400: the shop buys items back at 60%", async () => {
		const res = await send("PUT", `${ADMIN}/settings`, as("root"), {
			...DAILY_SALE_DEFAULTS,
			maxPercent: 45,
		});
		expect(res.status).toBe(400);
	});

	test("root saves, rolls again and switches off; the shop follows", async () => {
		await Promise.all(
			Array.from({ length: 6 }, () => makeItem({ price: 1000 }))
		);
		const settings = { ...DAILY_SALE_DEFAULTS, count: 2 };
		const saved = await send("PUT", `${ADMIN}/settings`, as("root"), settings);
		expect(saved.status).toBe(200);
		const body = dailySalesAdminSchema.parse(await saved.json());
		expect(body.settings).toEqual(settings);
		expect(body.today.items).toHaveLength(2);

		const row = await send("GET", "/shop/daily-sales", null);
		expect(row.status).toBe(200);
		expect(row.headers.get("cache-control")).toMatch(PUBLIC_MAX_AGE);
		const deals = dailySalesSchema.parse(await row.json());
		expect(deals.items).toEqual(body.today.items);
		expect(Date.parse(deals.endsAt)).toBeGreaterThan(Date.parse(deals.now));

		const rolled = await send("POST", `${ADMIN}/reroll`, as("root"));
		expect(rolled.status).toBe(200);
		expect(((await rolled.json()) as DailySalesAdmin).history[0]?.rolls).toBe(
			2
		);

		const off = await send("PUT", `${ADMIN}/settings`, as("root"), {
			...settings,
			enabled: false,
		});
		expect(off.status).toBe(200);
		const empty = await send("GET", "/shop/daily-sales", null);
		expect(((await empty.json()) as DailySales).items).toEqual([]);
		const refused = await send("POST", `${ADMIN}/reroll`, as("root"));
		expect(refused.status).toBe(409);
		expect(await errorCode(refused)).toBe("DAILY_SALES_OFF");
	});
});

describe("the price a buyer was shown", () => {
	test("a higher price is refused, the right one is charged", async () => {
		const itemId = await makeItem({ price: 1000 });
		const buyer = await player(5000);
		const refused = await send("POST", "/shop/buy", buyer, {
			expectedPrice: 750,
			itemId,
		});
		expect(refused.status).toBe(409);
		expect(await errorCode(refused)).toBe("PRICE_CHANGED");
		const bought = await send("POST", "/shop/buy", buyer, {
			expectedPrice: 1000,
			itemId,
		});
		expect(bought.status).toBe(200);
		await send("POST", "/cart/items", buyer, { itemId });
		const cart = await send("POST", "/cart/checkout", buyer, {
			expectedTotal: 750,
		});
		expect(cart.status).toBe(409);
		expect(await errorCode(cart)).toBe("PRICE_CHANGED");
	});
});

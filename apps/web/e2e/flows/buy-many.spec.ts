// Buying many of one thing (#1823): pressing "+" only moves a number on the
// page. It used to send a request for every press, ran into the server's limit
// and the purchase failed.
import { expect, type Page, type Request, test } from "@playwright/test";

import { type Api, me, openSession } from "./helpers";

// In order, one worker, on an account whose credits no other flow touches or
// measures: lost-ack.spec.ts and journeys.spec.ts run in parallel.
test.describe.configure({ mode: "default" });

const REMOVE = /^Remove .* from cart$/;

interface Item {
	id: string;
	name: string;
	salePrice: number;
}

async function shopItem(api: Api, search: string): Promise<Item> {
	const { body } = await api.get<{ items: Item[] }>(
		`/api/commerce/shop/items?search=${encodeURIComponent(search)}`
	);
	const item = body.items.find((i) => i.name.includes(search));
	expect(item, `catalogue item ${search}`).toBeTruthy();
	return item as Item;
}

async function owned(api: Api, itemId: string) {
	const { body } = await api.get<{ counts: Record<string, number> }>(
		"/api/commerce/owned"
	);
	return body.counts[itemId] ?? 0;
}

/** Every request that changes something in the shop or the cart from now on. */
function shopWrites(page: Page) {
	const sent: Request[] = [];
	page.on("request", (request) => {
		if (
			request.method() !== "GET" &&
			new URL(request.url()).pathname.startsWith("/api/commerce/")
		) {
			sent.push(request);
		}
	});
	return sent;
}

test("shop: 200 presses of + and Buy are one request, one charge and 200 copies", async ({
	browser,
}) => {
	const { api, page } = await openSession(browser, "modNew");
	const item = await shopItem(api, "Sandvich");
	const before = { count: await owned(api, item.id), me: await me(api) };
	expect(before.me.balances.credits).toBeGreaterThanOrEqual(
		200 * item.salePrice
	);

	await page.goto("/shop");
	await page.getByRole("searchbox", { name: "Search items" }).fill(item.name);
	await page
		.getByRole("button", { name: new RegExp(item.name) })
		.first()
		.click();
	const dialog = page.getByRole("dialog");
	const amount = dialog.getByRole("textbox", { name: /How many/ });
	await expect(amount).toHaveValue("1");
	const more = dialog.getByRole("button", { name: "One more" });
	const sent = shopWrites(page);
	for (let press = 1; press < 200; press += 1) {
		await more.click();
	}
	await expect(amount).toHaveValue("200");
	// The most one purchase takes: the 200th press has nothing left to add.
	await expect(more).toBeDisabled();
	expect(sent).toHaveLength(0);

	// At a limit nothing is bought, and the page keeps the amount and says so.
	await page.route(
		"**/api/commerce/shop/buy",
		(route) =>
			route.fulfill({
				headers: { "retry-after": "7" },
				json: { error: { code: "RATE_LIMITED", message: "Too many requests" } },
				status: 429,
			}),
		{ times: 1 }
	);
	const buy = dialog.getByRole("button", { name: /Buy 200 now/ });
	await buy.click();
	await expect(page.getByText(/Nothing was bought just now/)).toBeVisible();
	await expect(page.getByText(/Try again in 7 seconds/)).toBeVisible();
	await expect(amount).toHaveValue("200");

	const answer = page.waitForResponse((r) =>
		r.url().endsWith("/api/commerce/shop/buy")
	);
	await buy.click();
	expect((await answer).status()).toBe(200);
	await expect(page.getByText(/Purchased 200 × /)).toBeVisible();

	expect(sent).toHaveLength(2);
	expect(sent[0]?.headers()["idempotency-key"]).toBe(
		sent[1]?.headers()["idempotency-key"]
	);
	expect((await me(api)).balances.credits).toBe(
		before.me.balances.credits - 200 * item.salePrice
	);
	expect(await owned(api, item.id)).toBe(before.count + 200);
});

test("cart: many presses of + are saved with a few requests", async ({
	browser,
}) => {
	const { api, page } = await openSession(browser, "modNew");
	const cart = await api.get<{ lines: { item: { id: string } }[] }>(
		"/api/commerce/cart"
	);
	await Promise.all(
		cart.body.lines.map((line) =>
			api.send("DELETE", `/api/commerce/cart/items/${line.item.id}`)
		)
	);
	const item = await shopItem(api, "Sandvich");
	await api.send("POST", "/api/commerce/cart/items", { itemId: item.id });

	await page.goto("/cart");
	const amount = page.getByRole("textbox", { name: /How many/ });
	await expect(amount).toHaveValue("1");
	const sent = shopWrites(page);
	const more = page.getByRole("button", { name: "One more" });
	for (let press = 1; press < 100; press += 1) {
		await more.click();
	}
	await expect(amount).toHaveValue("100");
	await expect
		.poll(async () => {
			const saved = await api.get<{ count: number }>("/api/commerce/cart");
			return saved.body.count;
		})
		.toBe(100);
	// One save at the end; a slow machine may pause long enough for a few.
	expect(sent.length).toBeLessThan(10);

	// Typing works too, and the bin empties the line with one request.
	await amount.fill("40");
	await expect(amount).toHaveValue("40");
	await page.getByRole("button", { name: REMOVE }).click();
	await expect(page.getByText("Your shopping cart is empty")).toBeVisible();
	await expect
		.poll(async () => {
			const saved = await api.get<{ count: number }>("/api/commerce/cart");
			return saved.body.count;
		})
		.toBe(0);
});

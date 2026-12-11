// Mutations whose answer never arrives (lost acknowledgement, proxy timeout,
// 503 OUTCOME_UNKNOWN) and other non-2xx answers: the UI must refetch what
// may have changed, reuse an attempt's Idempotency-Key only for that same
// attempt, and retire it on final answers. Requests are let through to the
// real API with `route.fetch()` and the answer is replaced, so the server
// state is real.
import type { Page, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";

import { me, openSession, runId } from "./helpers";

// In order, one worker. Purchases use the admin account and the trade moves
// gems only: journeys.spec.ts asserts exact credit deltas of `user` and
// `user2` in parallel.
test.describe.configure({ mode: "default" });

const OUTCOME_UNKNOWN = {
	error: {
		code: "OUTCOME_UNKNOWN",
		message: "We could not confirm whether this went through.",
	},
};

/** Let the request reach the API (it commits), then lose the answer. */
async function loseAnswer(route: Route) {
	await route.fetch();
	await route.fulfill({
		headers: { "retry-after": "2" },
		json: OUTCOME_UNKNOWN,
		status: 503,
	});
}

async function shopItem(page: Page, search: string) {
	const res = await page.request.get(
		`/api/commerce/shop/items?search=${encodeURIComponent(search)}`
	);
	const body = (await res.json()) as {
		items: { id: string; name: string; salePrice: number }[];
	};
	const item = body.items.find((i) => i.name.includes(search));
	expect(item, `catalogue item ${search}`).toBeTruthy();
	return item as { id: string; name: string; salePrice: number };
}

test("cart: a lost checkout ack refetches the cart, and a changed cart never replays the old purchase", async ({
	browser,
}) => {
	// frontend-cart-checkout-replays-stale-attempt
	const { api, page } = await openSession(browser, "admin");
	const cart = await api.get<{ lines: { item: { id: string } }[] }>(
		"/api/commerce/cart"
	);
	for (const line of cart.body.lines) {
		await api.send("DELETE", `/api/commerce/cart/items/${line.item.id}`);
	}
	const item = await shopItem(page, "Sandvich");
	expect(
		(await api.send("POST", "/api/commerce/cart/items", { itemId: item.id }))
			.status
	).toBeLessThan(300);
	const staleCart = (await api.get("/api/commerce/cart")).body;
	const before = await me(api);

	await page.goto("/cart");
	const checkoutButton = page.getByRole("button", { name: /^Checkout \(/u });
	await expect(checkoutButton).toBeEnabled();

	const keys: string[] = [];
	await page.route("**/api/commerce/cart/checkout", async (route) => {
		keys.push(String(route.request().headers()["idempotency-key"]));
		await loseAnswer(route);
	});
	// The worst case of the finding: the cart view keeps showing the old
	// lines (its refetch answers with the pre-checkout cart).
	const stale: { serve: boolean } = { serve: true };
	await page.route(
		(url) => url.pathname === "/api/commerce/cart",
		async (route) => {
			if (stale.serve && route.request().method() === "GET") {
				await route.fulfill({ json: staleCart });
				return;
			}
			await route.fallback();
		}
	);
	await checkoutButton.click();
	await expect(page.getByText(OUTCOME_UNKNOWN.error.message)).toBeVisible();
	// The purchase went through on the server.
	const afterFirst = await me(api);
	expect(afterFirst.balances.credits).toBe(
		before.balances.credits - item.salePrice
	);

	// The user adds the item again from the (stale) line: a new purchase.
	const added = page.waitForResponse(
		(r) =>
			r.url().endsWith("/api/commerce/cart/items") &&
			r.request().method() === "POST"
	);
	await page.getByRole("button", { name: "Add one" }).first().click();
	expect((await added).status()).toBeLessThan(300);
	stale.serve = false;
	await page.unroute("**/api/commerce/cart/checkout");

	const checkout = page.waitForResponse((r) =>
		r.url().endsWith("/api/commerce/cart/checkout")
	);
	const request = page.waitForRequest((r) =>
		r.url().endsWith("/api/commerce/cart/checkout")
	);
	await page.getByRole("button", { name: /^Checkout \(/u }).click();
	const second = await checkout;
	const secondKey = (await request).headers()["idempotency-key"];
	expect(secondKey).toBeTruthy();
	expect(secondKey).not.toBe(keys[0]);
	expect(second.status()).toBe(200);
	expect(second.headers()["idempotent-replayed"]).toBeUndefined();
	await expect(page.getByText("Thank you for your purchase")).toBeVisible();
	expect((await me(api)).balances.credits).toBe(
		afterFirst.balances.credits - item.salePrice
	);
});

test("trading: a lost accept ack refreshes the card instead of leaving it pending", async ({
	browser,
}) => {
	// frontend-trade-accept-retry-fresh-key + frontend-lost-ack-no-invalidation
	const receiver = await openSession(browser, "admin");
	const sender = await openSession(browser, "user2");
	const url = await receiver.api.get<{ partner: string; secret: string }>(
		"/api/market/trades/url"
	);
	const sent = await sender.api.send<{ id: string }>(
		"POST",
		"/api/market/trades",
		{ ...url.body, message: `e2e lost ack ${runId()}`, myGems: 1 }
	);
	expect(sent.status).toBe(201);
	const { id } = sent.body;
	const before = await me(receiver.api);

	const { page } = receiver;
	await page.goto("/trading");
	const card = page.locator(`#trade-${id}`);
	await page.route(`**/api/market/trades/${id}/accept`, loseAnswer);
	await card.getByRole("button", { name: "Accept", exact: true }).click();
	await page
		.getByRole("alertdialog")
		.getByRole("button", { name: "Accept trade" })
		.click();
	await expect(page.getByText(OUTCOME_UNKNOWN.error.message)).toBeVisible();
	// The trade was accepted: the page refetches and stops offering
	// Accept (the card moves to history or shows "Accepted").
	await expect(
		card.getByRole("button", { name: "Accept", exact: true })
	).toHaveCount(0);
	expect((await me(receiver.api)).balances.gems).toBe(before.balances.gems + 1);
	// A retry with a fresh key (e.g. after a reload) reports the accepted
	// trade instead of 404 NOT_FOUND.
	const retry = await receiver.api.send<{ status: string }>(
		"POST",
		`/api/market/trades/${id}/accept`
	);
	expect(retry.status).toBe(200);
	expect(retry.body.status).toBe("accepted");
	expect((await me(receiver.api)).balances.gems).toBe(before.balances.gems + 1);
});

test("shop: a final 409 retires the attempt key, so the next Buy now is a new purchase", async ({
	browser,
}) => {
	// frontend-attempt-key-not-retired-after-terminal-409
	const { page } = await openSession(browser, "admin");
	await page.goto("/shop");
	await page.getByRole("textbox", { name: "Search items" }).fill("Sandvich");
	await page
		.getByRole("button", { name: /Sandvich/u })
		.first()
		.click();
	const dialog = page.getByRole("dialog");
	const keys: string[] = [];
	page.on("request", (r) => {
		if (r.url().endsWith("/api/commerce/shop/buy") && r.method() === "POST") {
			keys.push(String(r.headers()["idempotency-key"]));
		}
	});
	await page.route(
		"**/api/commerce/shop/buy",
		(route) =>
			route.fulfill({
				json: {
					error: {
						code: "IDEMPOTENT_REPLAY_UNAVAILABLE",
						message: "This purchase already went through. Reload the page.",
					},
				},
				status: 409,
			}),
		{ times: 1 }
	);
	await dialog.getByRole("button", { name: /Buy now/u }).click();
	await expect(page.getByText(/already went through/u)).toBeVisible();
	const bought = page.waitForResponse((r) =>
		r.url().endsWith("/api/commerce/shop/buy")
	);
	await dialog.getByRole("button", { name: /Buy now/u }).click();
	expect((await bought).status()).toBe(200);
	expect(keys).toHaveLength(2);
	expect(keys[1]).not.toBe(keys[0]);
});

test("an ended session shows one sign-in toast and the shell signs out", async ({
	browser,
}) => {
	// frontend-session-expiry-shell-stale
	const { context, page } = await openSession(browser, "admin");
	await page.goto("/shop");
	await expect(
		page.getByRole("link", { name: "Sign in with Steam" })
	).toHaveCount(0);
	await page.getByRole("textbox", { name: "Search items" }).fill("Sandvich");
	await page
		.getByRole("button", { name: /Sandvich/u })
		.first()
		.click();
	const buyNow = page
		.getByRole("dialog")
		.getByRole("button", { name: /Buy now/u });
	await expect(buyNow).toBeEnabled();
	// The session ends while the page is open (expiry, sign-out elsewhere).
	await context.clearCookies();
	const buy = page.waitForResponse((r) =>
		r.url().endsWith("/api/commerce/shop/buy")
	);
	await buyNow.click();
	expect((await buy).status()).toBe(401);
	const toast = page.locator("[data-sonner-toast]", {
		hasText: "You are signed out",
	});
	await expect(toast).toHaveCount(1);
	await expect(toast.getByRole("button", { name: "Sign in" })).toBeVisible();
	// The dialog now offers sign-in, and the top bar stops showing the
	// account and its balances at once (not at the next 60 s /viewer poll).
	await expect(
		page.getByRole("dialog").getByText("Sign in to buy")
	).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(
		page.getByRole("link", { name: "Sign in with Steam" }).first()
	).toBeVisible();
	await expect(page.getByRole("button", { name: /^Credits:/u })).toHaveCount(0);
});

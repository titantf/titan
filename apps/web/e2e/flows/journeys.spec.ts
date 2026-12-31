// Key user journeys on the seeded demo data, driven through the UI with
// API-level checks of the effects (balances, idempotent replays, state).
// Each test signs in as a seeded account (storage states from global-setup).
import { expect, type Page, test } from "@playwright/test";

import { BASE_URL } from "../env";
import { routeDemoCdn } from "../fixtures";
import { clickUntil, me, openSession, runId } from "./helpers";

/** The coinflip pages: a click can wait a minute there. */
const SLOW_PAGE_MS = 80_000;

// In order, one worker (journeys share accounts and assert balance deltas),
// but a failing journey does not skip the others.
test.describe.configure({ mode: "default" });

test("shop: buy an item, and an exact replay is not charged twice", async ({
	browser,
}) => {
	const { api, page } = await openSession(browser, "user");
	const before = await me(api);

	await page.goto("/shop");
	await page.getByRole("searchbox", { name: "Search items" }).fill("Sandvich");
	await page
		.getByRole("button", { name: /Sandvich/ })
		.first()
		.click();
	const dialog = page.getByRole("dialog");
	await expect(dialog).toBeVisible();
	const buyRequest = page.waitForRequest(
		(r) => r.url().endsWith("/api/commerce/shop/buy") && r.method() === "POST"
	);
	const buyResponse = page.waitForResponse((r) =>
		r.url().endsWith("/api/commerce/shop/buy")
	);
	await dialog.getByRole("button", { name: /Buy now/ }).click();
	const request = await buyRequest;
	const response = await buyResponse;
	expect(response.status()).toBe(200);
	// The item turns up in the same window.
	const bought = page.getByRole("dialog", { name: "Bought" });
	await expect(bought).toContainText("Sandvich");
	await expect(bought).toContainText("It is in your inventory.");

	const afterBuy = await me(api);
	const price = before.balances.credits - afterBuy.balances.credits;
	expect(price).toBeGreaterThan(0);

	// Replay the exact request (same Idempotency-Key + body): stored response,
	// `Idempotent-Replayed: true`, no second charge.
	const key = request.headers()["idempotency-key"];
	expect(key).toBeTruthy();
	const replay = await api.send(
		"POST",
		"/api/commerce/shop/buy",
		request.postDataJSON(),
		{
			idempotencyKey: key,
		}
	);
	expect(replay.status).toBe(200);
	expect(replay.headers["idempotent-replayed"]).toBe("true");
	expect(replay.body).toEqual(await response.json());
	expect((await me(api)).balances.credits).toBe(afterBuy.balances.credits);

	// Same key, different payload → 409 IDEMPOTENCY_KEY_REUSED.
	const reused = await api.send(
		"POST",
		"/api/commerce/shop/buy",
		{ itemId: "000000000000000000000000" },
		{ idempotencyKey: key }
	);
	expect(reused.status).toBe(409);
	expect((reused.body as { error: { code: string } }).error.code).toBe(
		"IDEMPOTENCY_KEY_REUSED"
	);
});

test("market: list an item, another player buys it", async ({ browser }) => {
	const seller = await openSession(browser, "user");
	const buyer = await openSession(browser, "user2");
	// Something cheap and fresh to sell (bought through the API first).
	const shop = await seller.api.get<{ items: { id: string; name: string }[] }>(
		"/api/commerce/shop/items?search=Bottle"
	);
	const item = shop.body.items?.find((i) => i.name.includes("Bonk"));
	test.skip(!item, "catalogue item missing — reseed");
	await seller.api.send("POST", "/api/commerce/shop/buy", { itemId: item?.id });

	const { page } = seller;
	await page.goto("/market");
	const dialog = page.getByRole("dialog", { name: /Sell on the Market/ });
	await clickUntil(page.getByRole("button", { name: "Sell an item" }), dialog);
	await dialog.getByRole("searchbox", { name: "Search items" }).fill("Bonk");
	await dialog.getByRole("button", { name: /Bonk/ }).first().click();
	await dialog.getByLabel("Price ($)").fill("0.75");
	const created = page.waitForResponse(
		(r) =>
			r.url().endsWith("/api/market/listings") &&
			r.request().method() === "POST"
	);
	await dialog
		.getByRole("button", { name: /List|Sell/ })
		.last()
		.click();
	const listing = await (await created).json();
	const itemRef = listing.listing?.item?.id ?? listing.item?.id ?? item?.id;

	const before = await me(buyer.api);
	await buyer.page.goto(`/market/${itemRef}`);
	const buy = buyer.page.waitForResponse((r) =>
		/\/api\/market\/listings\/[a-f0-9]+\/buy$/.test(r.url())
	);
	await buyer.page
		.getByRole("button", { name: /Buy \(\s*\$0\.75 credits/ })
		.first()
		.click();
	// Buying asks first, restating the price.
	const confirm = buyer.page.getByRole("alertdialog");
	await expect(confirm).toBeVisible();
	await expect(confirm).toContainText("$0.75 credits");
	await confirm.getByRole("button", { name: "Buy", exact: true }).click();
	expect((await buy).status()).toBe(200);
	expect((await me(buyer.api)).balances.credits).toBe(
		before.balances.credits - 75
	);
});

test("trading: accepting an offer asks for confirmation first", async ({
	browser,
}) => {
	const receiver = await openSession(browser, "user");
	const sender = await openSession(browser, "user2");
	const url = await receiver.api.get<{ partner: string; secret: string }>(
		"/api/market/trades/url"
	);
	const sent = await sender.api.send<{ id: string }>(
		"POST",
		"/api/market/trades",
		{ ...url.body, message: `e2e gift ${runId()}`, myCredits: 0.25 }
	);
	expect(sent.status).toBe(201);
	const { id } = sent.body;
	const before = await me(receiver.api);

	const { page } = receiver;
	await page.goto("/trading");
	const card = page.locator(`#trade-${id}`);
	let accepted = false;
	page.on("request", (r) => {
		if (r.url().endsWith(`/api/market/trades/${id}/accept`)) {
			accepted = true;
		}
	});
	await card.getByRole("button", { name: "Accept", exact: true }).click();
	const confirm = page.getByRole("alertdialog");
	await expect(confirm).toContainText("You give nothing");
	await expect(confirm).toContainText("You get $0.25");
	// Backing out sends nothing.
	await confirm.getByRole("button", { name: "Cancel" }).click();
	await expect(confirm).toBeHidden();
	expect(accepted).toBe(false);

	await card.getByRole("button", { name: "Accept", exact: true }).click();
	const accept = page.waitForResponse((r) =>
		r.url().endsWith(`/api/market/trades/${id}/accept`)
	);
	await page
		.getByRole("alertdialog")
		.getByRole("button", { name: "Accept trade" })
		.click();
	expect((await accept).status()).toBe(200);
	expect((await me(receiver.api)).balances.credits).toBe(
		before.balances.credits + 25
	);
});

test("commerce: /plus goal uses the goal currency, /billing offers Titan+ without card payments", async ({
	browser,
}) => {
	const { api, page } = await openSession(browser, "user");
	const plus = await api.get<{ goal: { currency: string } | null }>(
		"/api/commerce/plus"
	);
	await page.goto("/plus");
	await expect(page.getByRole("heading", { name: "Titan+" })).toBeVisible();
	const goal = page.getByTestId("plus-goal");
	// No real server cost yet: no goal card rather than a made-up goal (#954).
	if (plus.body.goal === null) {
		await expect(goal).toHaveCount(0);
	} else {
		await expect(goal).toContainText(plus.body.goal.currency);
		if (plus.body.goal.currency !== "USD") {
			await expect(goal).not.toContainText("$");
		}
	}

	const billing = await api.get<{ payments: unknown[]; subscription: unknown }>(
		"/api/commerce/billing"
	);
	await page.goto("/billing");
	await expect(page.getByRole("heading", { name: "Billing" })).toBeVisible();
	const portal = page.getByRole("button", {
		name: billing.body.subscription ? "Manage or cancel" : "Card receipts",
	});
	if (billing.body.payments.length === 0 && !billing.body.subscription) {
		await expect(
			page.locator('main a[href="/plus"]', { hasText: "Get Titan+" })
		).toBeVisible();
		await expect(portal).toHaveCount(0);
	} else {
		await expect(portal).toBeVisible();
	}
});

test("collection: progress is never shown in red", async ({ browser }) => {
	const { page } = await openSession(browser, "user");
	await page.goto("/collection");
	await expect(page.getByText(/ \/ .* items/).first()).toBeVisible();
	await expect(page.locator("main .text-destructive")).toHaveCount(0);
});

test("forum: create a thread and reply to it", async ({ browser }) => {
	const { page } = await openSession(browser, "user");
	const title = `E2E thread ${runId()}`;
	await page.goto("/forum/new");
	await page.getByLabel("Title").fill(title);
	await page
		.getByLabel("Content")
		.fill("Created by the Playwright journey. **Markdown** works.");
	await page.getByRole("button", { name: "Create thread" }).click();
	await page.waitForURL(/\/forum\/thread\/[a-f0-9]{24}/);
	await expect(page.getByRole("heading", { name: title })).toBeVisible();

	// The reply box is folded into a pill until it is tapped.
	const reply = page.getByRole("textbox", { name: /^Reply/ });
	await clickUntil(page.locator("[data-composer-pill]"), reply);
	await reply.fill("First reply from the e2e suite.");
	await page.getByRole("button", { name: "Post", exact: true }).click();
	await expect(page.getByText("First reply from the e2e suite.")).toBeVisible();
});

test("coinflip: two players put in the same lucky coins, the winner gets them all", async ({
	browser,
}) => {
	// Three pages draw the coin without a graphics card here: a click can wait a minute.
	test.setTimeout(240_000);
	const host = await openSession(browser, "user");
	const joiner = await openSession(browser, "user2");
	const coinsOf = async ({ api }: typeof host) =>
		(await me(api)).balances.luckycoins;
	const before = [await coinsOf(host), await coinsOf(joiner)] as const;

	// Items are no stake any more: such a request is refused.
	const items = await host.api.send("POST", "/api/coinflip/coinflips", {
		items: ["0123456789abcdef01234567"],
		side: 1,
	});
	expect(items.status).toBe(400);

	await host.page.goto("/arcade/coinflips");
	const create = host.page.getByRole("dialog", { name: "New coinflip" });
	await clickUntil(
		// With no open flip the Open card has one too.
		host.page.getByRole("button", { name: "New coinflip" }).first(),
		create,
		SLOW_PAGE_MS
	);
	const red = create.getByRole("button", { name: "Create as Red" });
	await expect(red).toBeDisabled();
	await create.getByRole("textbox", { name: "Lucky coins" }).fill("3");
	await red.click();
	await host.page.waitForURL(/\/arcade\/coinflips\/\d+$/);
	await expect(
		host.page.getByRole("button", { name: "Cancel & return coins" })
	).toBeVisible();
	expect(await coinsOf(host)).toBe(before[0] - 3);

	// A visitor without an account has the open lobby on a phone.
	const visitor = await browser.newContext({
		baseURL: BASE_URL,
		storageState: { cookies: [], origins: [] },
		viewport: { height: 844, width: 390 },
	});
	const phone = await visitor.newPage();
	await routeDemoCdn(phone);
	await phone.goto(host.page.url());
	await expect(phone.getByText("Sign in to join")).toBeVisible();

	await joiner.page.goto(host.page.url());
	const join = joiner.page.getByRole("dialog", { name: /Join coinflip/ });
	await clickUntil(
		joiner.page.getByRole("button", { name: /Join as Blue/ }),
		join,
		SLOW_PAGE_MS
	);

	// Everybody who watches sees the coin in the air, then the same result (#1761).
	const flying = (page: Page, timeout = 20_000) =>
		expect(
			page.getByRole("status").filter({ hasText: "Flipping…" })
		).toBeVisible({ timeout });
	const result = (page: Page) =>
		page.getByRole("status").filter({ hasText: /(?:Red|Blue) wins\./u });
	const pages = [host.page, joiner.page, phone];
	await Promise.all([
		// Counted from the click, which waits for the drawing too.
		...pages.map((page) => flying(page, SLOW_PAGE_MS)),
		join.getByRole("button", { name: /Put in/ }).click(),
	]);
	await expect(join).toBeHidden();
	const results: (string | null)[] = [];
	for (const page of pages) {
		await expect(result(page)).toBeVisible({ timeout: 20_000 });
		results.push(await result(page).textContent());
	}
	expect(new Set(results).size).toBe(1);
	await Promise.all([
		flying(phone),
		phone.getByRole("button", { name: "Replay" }).click(),
	]);
	await expect(result(phone)).toHaveText(results[0] ?? "", {
		timeout: 20_000,
	});
	await visitor.close();
	await expect(joiner.page.getByText("Winner", { exact: true })).toBeVisible({
		timeout: 20_000,
	});

	const after = [await coinsOf(host), await coinsOf(joiner)] as const;
	expect(Math.abs(after[0] - before[0])).toBe(3);
	expect(after[0] + after[1]).toBe(before[0] + before[1]);
	await host.context.close();
	await joiner.context.close();
});

test("jackpot: a player joins with lucky coins, once per round", async ({
	browser,
}) => {
	const { api, context, page } = await openSession(browser, "user");
	const before = (await me(api)).balances.luckycoins;
	await page.goto("/arcade/jackpot");
	const dialog = page.getByRole("dialog", { name: "Join the Super Jackpot" });
	await clickUntil(
		page.getByRole("button", { name: "Join jackpot" }).first(),
		dialog
	);
	await dialog.getByRole("textbox", { name: "Lucky coins" }).fill("2");
	await expect(dialog.getByText(/Your chance now/)).toBeVisible();
	await dialog.getByRole("button", { name: "Join jackpot" }).click();
	await expect(dialog).toBeHidden();
	await expect(page.getByRole("button", { name: "Entered" })).toBeDisabled();
	expect((await me(api)).balances.luckycoins).toBe(before - 2);
	await context.close();
});

test("support: open a ticket, staff replies, owner answers", async ({
	browser,
}) => {
	const user = await openSession(browser, "user");
	const admin = await openSession(browser, "admin");
	const subject = `E2E ticket ${runId()}`;
	await user.page.goto("/tickets/new");
	await user.page.getByLabel("Category").click();
	await user.page.getByRole("option", { name: "Website Bug" }).click();
	await user.page.getByLabel("Subject").fill(subject);
	await user.page
		.getByLabel("Message")
		.fill("The page goes blank after I click buy. Steps: …");
	await user.page.getByRole("button", { name: "Open ticket" }).click();
	await user.page.waitForURL(/\/tickets\/\d+$/);
	const number = user.page.url().split("/").pop();

	await admin.page.goto(`/admin/support/tickets/${number}`);
	await admin.page
		.getByRole("textbox", { name: /Leave a reply/ })
		.fill("Thanks — fixed in the next deploy.");
	const staffReply = admin.page.waitForResponse(
		(r) =>
			r.url().endsWith(`/tickets/${number}/replies`) &&
			r.request().method() === "POST"
	);
	await admin.page.getByRole("button", { name: "Post reply" }).click();
	expect((await staffReply).status()).toBeLessThan(300);
	// The thread re-renders with the reply (router refresh).
	await expect(
		admin.page.getByText("Thanks — fixed in the next deploy.")
	).toBeVisible();

	await user.page.reload();
	await expect(
		user.page.getByText("Thanks — fixed in the next deploy.")
	).toBeVisible();
	await user.page
		.getByRole("textbox", { name: /Leave a reply/ })
		.fill("Confirmed, thank you!");
	await user.page.getByRole("button", { name: "Post reply" }).click();
	await expect(user.page.getByText("Confirmed, thank you!")).toBeVisible();
});

test("admin: ban a user from the console", async ({ browser }) => {
	const admin = await openSession(browser, "admin");
	const users = await admin.api.get<{ items: { id: string; name: string }[] }>(
		"/api/admin/users?q=Spammer"
	);
	const target = users.body.items?.[0];
	test.skip(!target, "seeded user Spammer Steve missing");
	// Re-runnable: start from an unbanned target.
	await admin.api.send("POST", `/api/admin/users/${target?.id}/unban`, {
		reason: "e2e reset",
	});
	await admin.page.goto(`/admin/users/${target?.id}`);
	// The actions with consequences are together in one menu (#1702).
	const actions = admin.page.getByRole("button", {
		name: "Actions",
		exact: true,
	});
	const banItem = admin.page.getByRole("menuitem", {
		name: "Ban",
		exact: true,
	});
	const unbanItem = admin.page.getByRole("menuitem", { name: "Unban" });
	await actions.click();
	await banItem.click();
	const dialog = admin.page.getByRole("dialog", { name: "Ban user" });
	await dialog.getByLabel("Reason").fill("Spamming trade chat (e2e)");
	const banned = admin.page.waitForResponse((r) =>
		r.url().endsWith(`/api/admin/users/${target?.id}/ban`)
	);
	await dialog.getByRole("button", { name: "Ban", exact: true }).click();
	expect((await banned).status()).toBe(200);
	await expect(dialog).toBeHidden();
	await actions.click();
	await expect(unbanItem).toBeVisible();
	const detail = await admin.api.get<{
		user?: { banned?: boolean };
		banned?: boolean;
	}>(`/api/admin/users/${target?.id}`);
	expect(detail.body.user?.banned ?? detail.body.banned).toBe(true);
	// The page says why they are banned; unban asks for a reason first.
	await expect(
		admin.page.getByText("Spamming trade chat (e2e)").first()
	).toBeVisible();
	await unbanItem.click();
	const unbanDialog = admin.page.getByRole("dialog", { name: /Unban/ });
	const confirm = unbanDialog.getByRole("button", {
		name: "Unban",
		exact: true,
	});
	await confirm.click();
	await expect(
		unbanDialog.getByText("Give a reason for the audit log.")
	).toBeVisible();
	await unbanDialog.getByLabel("Reason").fill("Appeal accepted (e2e)");
	const unbanned = admin.page.waitForResponse((r) =>
		r.url().endsWith(`/api/admin/users/${target?.id}/unban`)
	);
	await confirm.click();
	expect((await unbanned).status()).toBe(200);
	await actions.click();
	await expect(banItem).toBeVisible();
});

// The shop's bundles (#314) and a trade order that stays (#1734), on a desktop
// and a phone: staff with the root role make a bundle, a player buys it and
// has every item, and it leaves the shop when it is switched off. An exchange
// paid by Steam trade shows the same order after a refresh, and in a new tab.
import { type Browser, expect, type Page, test } from "@playwright/test";

import { forceTheme, routeDemoCdn } from "../fixtures";
import { type Api, clearRewards, me, runId } from "../flows/helpers";
import { signIn } from "../two-step/kit";
import {
	onlyLocal,
	openScreen,
	pressToOpen,
	type Screen,
	SLOW,
	WIDTHS,
	type Width,
	write,
} from "./kit";

/** What is in the bundle, and how many: 5.50 credits when bought apart. */
const ITEMS = [
	["Sandvich", 2],
	["Name Tag", 1],
	["Battle Cry", 1],
] as const;
const PRICE = 240;
/** A demo player no other walk buys with. */
const BUYER = "u08";
const BUNDLES = "/api/commerce/shop/bundles";
/** The shop is a shared copy for half a minute, and one older after it. */
const SHARED = { intervals: [5000], timeout: 180_000 };

const ORDERS = "/api/tradebot/orders";
const EXCHANGE = "/bank/exchange?pay=keys&get=plus";
const CODE = /TITAN-[A-Z0-9]{4}-[A-Z0-9]{4}/;
const KEYS = /^\d+ keys?$/;
const SPACES = /\s+/g;
/** Steam's own number for the first account. */
const FIRST_ACCOUNT = BigInt("76561197960265728");

/** A demo account by its key: the kit signs in only the five it knows. */
async function openAs(browser: Browser, key: string, width: Width) {
	const screen = await openScreen(browser, "admin", width);
	await signIn(screen.context, key);
	await clearRewards(screen.api);
	return screen;
}

/** How many of each bundle item the player has. */
async function owned(api: Api): Promise<number[]> {
	const counts: number[] = [];
	for (const [name] of ITEMS) {
		const { body, status } = await api.get<{
			items: { count: number; name: string }[];
		}>(
			`/api/inventory/users/me/items?search=${encodeURIComponent(name)}&limit=500`
		);
		expect(status).toBe(200);
		counts.push(
			body.items
				.filter((item) => item.name === name)
				.reduce((sum, { count }) => sum + count, 0)
		);
	}
	return counts;
}

const creditsOf = async (api: Api) => (await me(api)).balances.credits;

const adminList = (page: Page) =>
	page.locator('section[aria-labelledby="shop-bundles-admin"]');

const inShop = (page: Page, slug: string) =>
	page.locator(`a[href="/shop/bundles/${slug}"]`);

/** Root makes the bundle on /admin/commerce, on sale at once. */
async function makeBundle(root: Screen, name: string) {
	const { page, press, shoot } = root;
	await page.goto("/admin/commerce");
	const dialog = page.getByRole("dialog", { name: "New bundle" });
	await pressToOpen(
		root,
		adminList(page).getByRole("button", { name: "New bundle" }),
		dialog
	);
	await dialog.getByLabel("Name", { exact: true }).fill(name);
	await dialog.getByLabel("Description").fill("All you need for one night.");
	for (const [item, count] of ITEMS) {
		await dialog.getByLabel("Find an item to add").fill(item);
		const add = dialog.getByRole("button", {
			exact: true,
			name: `Add ${item}`,
		});
		await expect(add).toBeVisible(SLOW);
		await press(add);
		const many = dialog.getByLabel(`How many of ${item}`);
		await many.fill(String(count));
		await expect(many).toHaveValue(String(count));
	}
	await dialog.getByLabel("Price in credits").fill("2.40");
	const onSale = dialog.getByRole("switch", { name: "On sale in the shop" });
	await press(onSale);
	await expect(onSale).toBeChecked();
	await shoot("314-new-bundle");
	await press(dialog.getByRole("button", { name: "Save the bundle" }));
	await expect(page.getByText(`${name} made`).first()).toBeVisible(SLOW);

	await page.reload();
	const row = adminList(page).getByRole("listitem").filter({ hasText: name });
	await expect(row).toContainText("2 × Sandvich, Name Tag, Battle Cry", SLOW);
	await expect(row).toContainText("2.40");
	await expect(row.getByText("Off", { exact: true })).toHaveCount(0);
	await row.scrollIntoViewIfNeeded();
	await shoot("314-admin");
}

/** The player finds it in the shop, sees what is in it and buys it. */
async function buyBundle(buyer: Screen, name: string, slug: string) {
	const { api, page, press, shoot } = buyer;
	const tile = inShop(page, slug).first();
	await expect(async () => {
		await page.goto("/shop");
		await expect(tile).toBeVisible({ timeout: 5000 });
	}).toPass(SHARED);
	await expect(tile).toContainText(name);
	await expect(tile).toContainText("2.40");
	await tile.scrollIntoViewIfNeeded();
	await shoot("314-shop");
	await press(tile);
	await page.waitForURL(`**/shop/bundles/${slug}`);
	await expect(page.getByRole("heading", { level: 1, name })).toBeVisible(SLOW);
	for (const [item, count] of ITEMS) {
		const words = count > 1 ? `Open ${item}, ${count} of them` : `Open ${item}`;
		await expect(
			page.getByRole("button").filter({ hasText: words })
		).toBeVisible();
	}
	const price = page.getByRole("region", { name: "Price" });
	await expect(price).toContainText("2.40");
	await expect(price).toContainText("You save");
	await shoot("314-bundle");

	const [had, credits] = [await owned(api), await creditsOf(api)];
	await press(price.getByRole("button", { name: "Buy the bundle" }));
	await expect(page.getByText(`You have all of ${name}`).first()).toBeVisible(
		SLOW
	);
	await shoot("314-bought");
	const has = had.map((count, at) => count + (ITEMS[at]?.[1] ?? 0));
	expect(await owned(api)).toEqual(has);
	expect(await creditsOf(api)).toBe(credits - PRICE);
	// Loading the page again buys nothing more.
	await page.reload();
	await expect(price).toBeVisible(SLOW);
	expect(await owned(api)).toEqual(has);
	expect(await creditsOf(api)).toBe(credits - PRICE);

	for (const [item] of ITEMS) {
		await page.goto(`/inventory/me?q=${encodeURIComponent(item)}`);
		await expect(
			page
				.locator("main button", {
					has: page.getByRole("img", { exact: true, name: item }),
				})
				.first()
		).toBeVisible(SLOW);
	}
	await shoot("314-inventory");
}

async function switchOff(root: Screen, name: string) {
	const { page, press, shoot } = root;
	await page.goto("/admin/commerce");
	const dialog = page.getByRole("dialog", { name: `Edit ${name}` });
	await pressToOpen(
		root,
		adminList(page).getByRole("button", { exact: true, name: `Edit ${name}` }),
		dialog
	);
	const onSale = dialog.getByRole("switch", { name: "On sale in the shop" });
	await expect(onSale).toBeChecked();
	await press(onSale);
	await expect(onSale).not.toBeChecked();
	await press(dialog.getByRole("button", { name: "Save the bundle" }));
	await expect(page.getByText(`${name} saved`).first()).toBeVisible(SLOW);
	await page.reload();
	const row = adminList(page).getByRole("listitem").filter({ hasText: name });
	await expect(row.getByText("Off", { exact: true })).toBeVisible(SLOW);
	await row.scrollIntoViewIfNeeded();
	await shoot("314-off");
}

/** The player finds it nowhere any more, and can't buy it either. */
async function expectGone(buyer: Screen, name: string, slug: string) {
	const { api, page, shoot } = buyer;
	const credits = await creditsOf(api);
	const refused = await api.send("POST", `${BUNDLES}/${slug}/buy`, {
		expectedPrice: PRICE,
	});
	expect(refused.status).toBe(404);
	expect(await creditsOf(api)).toBe(credits);
	await expect(async () => {
		// The page comes with its bundles (#3562); an empty shop on the way there
		// proves nothing, so its items must be in it.
		const html = await (await page.goto("/shop"))?.text();
		expect(html).toContain('src="/assets/');
		expect(html).not.toContain(slug);
		await expect(inShop(page, slug)).toHaveCount(0, { timeout: 3000 });
	}).toPass(SHARED);
	await shoot("314-gone");
	const title = page.getByRole("heading", { level: 1, name });
	await expect(async () => {
		await page.goto(`/shop/bundles/${slug}`);
		await expect(title).toHaveCount(0, { timeout: 3000 });
		await expect(
			page.getByRole("button", { name: "Buy the bundle" })
		).toHaveCount(0);
	}).toPass(SHARED);
}

test("a bundle is made, bought once and taken out of the shop (#314)", async ({
	browser,
}) => {
	test.setTimeout(900_000);
	onlyLocal();
	for (const width of WIDTHS) {
		await test.step(width, async () => {
			const name = `Night kit ${runId()} ${width}`;
			const slug = name.toLowerCase().replaceAll(" ", "-");
			const root = await openAs(browser, "root", width);
			expect((await me(root.api)).user.role).toBe("root");
			const buyer = await openAs(browser, BUYER, width);
			const { user } = await me(buyer.api);
			await write(root.api, "POST", `/api/admin/users/${user.id}/balance`, {
				amount: 5000,
				currency: "credits",
				note: "To buy a bundle with",
			});
			await makeBundle(root, name);
			await buyBundle(buyer, name, slug);
			await switchOff(root, name);
			await expectGone(buyer, name, slug);
			await buyer.context.close();
			await root.context.close();
		});
	}
});

interface Order {
	code: string;
	expiresAt: string;
	id: string;
	status: string;
}

const currentOrder = async (api: Api): Promise<Order | null> => {
	const { body, status } = await api.get<{ order: Order | null }>(
		`${ORDERS}/current`
	);
	expect(status, "the trade bot is off: TRADEBOT_ENABLED").toBe(200);
	return body.order;
};

async function cancelOpenOrder(api: Api) {
	const order = await currentOrder(api);
	if (order) {
		// Refused when it is closed already, which is as good.
		await api.send("POST", `${ORDERS}/${order.id}/cancel`);
	}
}

/** A player with a trade URL and no order, on the exchange. */
async function readyToTrade(screen: Screen) {
	const { api, page } = screen;
	await cancelOpenOrder(api);
	const partner = BigInt((await me(api)).profile.steamId) - FIRST_ACCOUNT;
	await write(api, "PATCH", "/api/core/settings/privacy", {
		tradeUrl: `https://steamcommunity.com/tradeoffer/new/?partner=${partner}&token=e2eDemo1`,
	});
	await page.goto(EXCHANGE);
}

const startOf = (page: Page) =>
	page.getByRole("button", { name: "Start trade" });

async function startTrade({ page, press }: Screen) {
	await expect(startOf(page)).toBeEnabled(SLOW);
	const created = page.waitForResponse(
		(res) =>
			new URL(res.url()).pathname === ORDERS &&
			res.request().method() === "POST"
	);
	await press(startOf(page));
	expect([200, 201]).toContain((await created).status());
}

/** The order as the page shows it. Its countdown moves, so that stays out. */
async function shownOrder(page: Page) {
	const card = page
		.locator('[data-slot="card"]')
		.filter({ hasText: "Your order code" });
	await expect(card.getByText(CODE).first()).toBeVisible(SLOW);
	const textOf = async (side: string) => {
		const text = await card
			.getByText(side, { exact: true })
			.locator("xpath=following-sibling::p[1]")
			.innerText();
		return text.replace(SPACES, " ").trim();
	};
	const step = await card
		.getByRole("list", { name: "Order status" })
		.locator('li[aria-current="step"]')
		.innerText();
	return {
		code: CODE.exec(await card.innerText())?.[0],
		gets: await textOf("You get"),
		gives: await textOf("You give"),
		step: step.replace(SPACES, " ").trim(),
	};
}

async function expectCancelled(page: Page, code: string) {
	await expect(page.getByText("Your last order was cancelled")).toBeVisible(
		SLOW
	);
	await expect(
		page.getByText("Nothing was taken and nothing was added to your account.")
	).toBeVisible();
	await expect(startOf(page)).toBeVisible();
	await expect(page.getByText(code)).toHaveCount(0);
}

test("a refresh in a trade shows the same order (#1734)", async ({
	browser,
}) => {
	test.setTimeout(300_000);
	onlyLocal();
	for (const width of WIDTHS) {
		await test.step(width, async () => {
			const screen = await openScreen(browser, "user", width);
			const { api, context, page, press, shoot } = screen;
			await readyToTrade(screen);
			await startTrade(screen);

			const first = await shownOrder(page);
			const order = await currentOrder(api);
			expect(order).toMatchObject({ code: first.code, status: "pending" });
			expect(first.gives).toMatch(KEYS);
			expect(first.gets).toBe("1 month of Titan+");
			await shoot("1734-order");

			await page.reload();
			expect(await shownOrder(page)).toEqual(first);
			await shoot("1734-reloaded");

			// A new tab, without the choices in the address.
			const tab = await context.newPage();
			await routeDemoCdn(tab);
			await forceTheme(tab, "dark");
			const size = page.viewportSize();
			if (size) {
				await tab.setViewportSize(size);
			}
			await tab.goto("/bank/exchange");
			expect(await shownOrder(tab)).toEqual(first);
			const { code, expiresAt, id, status } = (await currentOrder(api)) ?? {};
			expect({ code, expiresAt, id, status }).toEqual({
				code: order?.code,
				expiresAt: order?.expiresAt,
				id: order?.id,
				status: "pending",
			});

			await page.bringToFront();
			await press(page.getByRole("button", { name: "Cancel order" }));
			await press(
				page
					.getByRole("alertdialog")
					.getByRole("button", { name: "Cancel order" })
			);
			const shown = first.code ?? "";
			await expectCancelled(page, shown);
			await page.goto(EXCHANGE);
			await page.reload();
			await expectCancelled(page, shown);
			await shoot("1734-cancelled");
			await expect(tab.getByText(shown)).toHaveCount(0, SLOW);
			expect(await currentOrder(api)).toMatchObject({
				code: shown,
				id: order?.id,
				status: "cancelled",
			});
			await context.close();
		});
	}
});

test("the Orders page lists an open trade order (#1734)", async ({
	browser,
}) => {
	test.setTimeout(240_000);
	onlyLocal();
	for (const width of WIDTHS) {
		await test.step(width, async () => {
			// Not the player of the walk above: each has one open order at a time.
			const screen = await openScreen(browser, "user2", width);
			const { api, context, page, press, shoot } = screen;
			await readyToTrade(screen);
			try {
				await startTrade(screen);
				const { code = "" } = await shownOrder(page);
				expect(code).not.toBe("");
				await page.goto("/orders");
				const pending = page.getByRole("tab", { name: "Pending" });
				await expect(async () => {
					await press(pending);
					await expect(pending).toHaveAttribute("aria-selected", "true", {
						timeout: 2000,
					});
				}).toPass(SLOW);
				await shoot("1734-orders");
				await expect(page.getByText(code)).toBeVisible(SLOW);
			} finally {
				await cancelOpenOrder(api);
				await context.close();
			}
		});
	}
});

// A button that goes away with its own press leaves the keyboard a place to go
// on from (project `a11y`, #6322): without one the next Tab starts at the top
// of the page. `mod` writes here, an account whose cart, wishlist and threads
// no other test looks at.
import {
	type Browser,
	expect,
	type Locator,
	type Page,
	test,
} from "@playwright/test";

import { ROLE_USERS } from "../env";
import { type Api, clearRewards, openSession, runId } from "../flows/helpers";
import { onlyLocal, SLOW, write } from "../social-proof/kit";
import { inDatabase } from "../two-step/kit";
import { activeInfo, session, settle } from "./kit";

/** The board takes a chip only from a wallet that can pay for it. */
const GIVE_COINS = `
	const { credit } = await import("@hype/db/lib/wallet");
	await credit(user._id, "luckycoins", 100, {
		reason: "seed.demo",
		ref: { type: "Seed" },
	});
`;

const NOTHING = "zzzz-no-such-thing";
const CART = "/api/commerce/cart";
const WISHES = "/api/commerce/wishlist/items";

/** Presses it with Enter; it goes away and something else has the focus. */
async function pressAndGoOn(page: Page, pressed: Locator) {
	await pressed.focus();
	await expect(pressed).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(pressed).toHaveCount(0);
	await expect
		.poll(async () => (await activeInfo(page)).isBody, { timeout: 5000 })
		.toBe(false);
}

const button = (page: Page, name: string) =>
	page.locator("main").getByRole("button", { exact: true, name });

async function moderator(browser: Browser) {
	onlyLocal();
	const mod = await openSession(browser, "mod");
	await clearRewards(mod.api);
	return mod;
}

interface Item {
	id: string;
	name: string;
}

async function shopItem(api: Api, search: string): Promise<Item> {
	const { body } = await api.get<{ items: Item[] }>(
		`/api/commerce/shop/items?search=${search}`
	);
	const item = body.items.find(({ name }) => name.includes(search));
	expect(item, search).toBeTruthy();
	return item as Item;
}

const shopItems = (api: Api) =>
	Promise.all([shopItem(api, "Sandvich"), shopItem(api, "Bottle")]);

test('market: "Show everything" leaves the focus on the page', async ({
	browser,
}) => {
	const { context, page } = await session(browser, "signed-out");
	await page.goto(`/market?q=${NOTHING}`);
	await settle(page);
	await pressAndGoOn(page, button(page, "Show everything"));
	await context.close();
});

for (const name of ["Clear filters", "Show everything"]) {
	test(`notifications: "${name}" leaves the focus on the page`, async ({
		browser,
	}) => {
		const { context, page } = await session(browser, "user");
		await page.goto(`/notifications?q=${NOTHING}`);
		await settle(page);
		await pressAndGoOn(page, button(page, name));
		await context.close();
	});
}

test("cart: removing a line goes on to the next, the last one to the shop", async ({
	browser,
}) => {
	const { api, context, page } = await moderator(browser);
	const old = await api.get<{ lines: { item: Item }[] }>(CART);
	for (const { item } of old.body.lines) {
		// biome-ignore lint/performance/noAwaitInLoops: one cart, one change at a time
		await write(api, "DELETE", `${CART}/items/${item.id}`);
	}
	const [first, last] = await shopItems(api);
	await write(api, "POST", `${CART}/items`, { itemId: first.id });
	await write(api, "POST", `${CART}/items`, { itemId: last.id });
	await page.goto("/cart");
	await settle(page);
	await pressAndGoOn(page, button(page, `Remove ${first.name} from cart`));
	await pressAndGoOn(page, button(page, `Remove ${last.name} from cart`));
	await expect(button(page, "Continue shopping")).toBeFocused();
	await context.close();
});

test("cart: a voucher that comes or goes keeps the focus in its box", async ({
	browser,
}) => {
	const { api, context, page } = await moderator(browser);
	const [, item] = await shopItems(api);
	// A guest's cart cannot be read, and the test above may run at the same time:
	// this one shows its own cart and saves nothing.
	const line = { item, lineTotal: 100, quantity: 1, unitPrice: 100 };
	const { body: empty } = await api.get<Record<string, unknown>>(CART);
	const cart = { ...empty, count: 1, lines: [line], total: 100 };
	const voucher = {
		code: "SUMMER",
		discount: 50,
		expiresAt: "2099-01-01T00:00:00.000Z",
		id: "65f000000000000000000001",
		items: [],
		kind: "fixed",
		name: "Summer voucher",
		problem: null,
		value: 50,
	};
	let shown: object = cart;
	await page.route("**/api/commerce/cart", (route) =>
		route.fulfill({ json: shown })
	);
	await page.route("**/api/commerce/cart/voucher", async (route) => {
		const { remove } = route.request().postDataJSON() as { remove?: true };
		shown = remove ? cart : { ...cart, voucher };
		await route.fulfill({ json: shown });
	});
	await page.goto("/cart");
	await settle(page);
	const box = page.getByRole("region", { exact: true, name: "Voucher" });
	await box.getByRole("textbox", { name: "Voucher code" }).fill("SUMMER");
	await pressAndGoOn(page, button(page, "Apply"));
	await expect(box).toBeFocused();
	await pressAndGoOn(page, button(page, "Remove Summer voucher"));
	await expect(box).toBeFocused();
	await context.close();
});

test("wishlist: removing an item goes on in the list", async ({ browser }) => {
	const { api, context, page } = await moderator(browser);
	const items = await shopItems(api);
	for (const { id } of items) {
		// biome-ignore lint/performance/noAwaitInLoops: one list, one change at a time
		await write(api, "PUT", `${WISHES}/${id}`);
	}
	await page.goto("/wishlist");
	await settle(page);
	for (const { name } of items) {
		// biome-ignore lint/performance/noAwaitInLoops: one press after the other
		await pressAndGoOn(page, button(page, `Remove ${name}`));
	}
	await context.close();
});

test("roulette: Undo and Clear leave the focus at the table", async ({
	browser,
}) => {
	const { context, page } = await moderator(browser);
	inDatabase("give Lucky Coins", GIVE_COINS, { KEY: ROLE_USERS.mod });
	await page.goto("/arcade/roulette");
	await settle(page);
	for (const name of ["Undo", "Clear"]) {
		// biome-ignore lint/performance/noAwaitInLoops: one press after the other
		await expect(async () => {
			if (!(await button(page, name).isVisible())) {
				await page.locator('[data-spot="straight-17"]').click();
			}
			await expect(button(page, name)).toBeEnabled({ timeout: 2000 });
		}).toPass(SLOW);
		await pressAndGoOn(page, button(page, name));
	}
	await context.close();
});

test("forum: a vote goes on at the results, a reaction taken back at the thread", async ({
	browser,
}) => {
	const { api, context, page } = await moderator(browser);
	const { id } = await write<{ id: string }>(
		api,
		"POST",
		"/api/forum/threads",
		{
			message: "Pick one for the evening.",
			poll: {
				length: 3600,
				options: ["Badwater Basin", "Gold Rush"],
				question: "Which map tonight?",
			},
			title: `The keyboard goes on ${runId()}`,
		}
	);
	const emotes = await api.get<{ all: Item[] }>("/api/forum/emotes");
	const emoteId = emotes.body.all[0]?.id;
	await write(api, "PUT", `/api/forum/threads/${id}/reactions`, {
		emoteId,
		reacted: true,
	});
	await page.goto(`/forum/thread/${id}`);
	await settle(page);
	await page.getByRole("radio", { name: "Gold Rush" }).check();
	await pressAndGoOn(page, button(page, "Vote"));
	expect((await activeInfo(page)).text).toContain("Badwater Basin");
	const reactions = page.locator(`[id="reactions-${id}"]`);
	await pressAndGoOn(page, reactions.getByRole("button"));
	await context.close();
});

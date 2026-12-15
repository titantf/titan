// Favourite servers (the stars on /servers): kept on the account, first in
// the list, the Favourites filter, the same on another device, and the Steam
// sign-in for a visitor. Titan Desktop reads and writes the same list.
import { expect, type Locator, type Page, test } from "@playwright/test";

import { BASE_URL } from "../env";
import { routeDemoCdn } from "../fixtures";
import { type Api, openSession } from "./helpers";

test.describe.configure({ mode: "serial" });

const PHONE = { height: 844, width: 390 };
const FAVORITES = "/api/servers/favorites";

interface Favorites {
	items: { name: string; serverId: string }[];
}

const saved = async (api: Api) => {
	const { body } = await api.get<Favorites>(FAVORITES);
	return body.items.map((item) => item.serverId);
};

async function clear(api: Api) {
	for (const id of await saved(api)) {
		await api.send("PUT", `/api/servers/${id}/favorite`, { favorited: false });
	}
}

const list = (page: Page) =>
	page
		.getByRole("region", { name: "Servers" })
		.getByRole("listitem")
		.filter({ has: page.getByRole("button", { name: /^Connect to / }) });
/** The server's name: the button after the star, which opens the server. */
const nameOf = (row: Locator) => row.getByRole("button").nth(1).textContent();
const first = (page: Page) => nameOf(list(page).first());
/** Opens the list; a seeded account can have gift dialogs waiting over it. */
async function openList(page: Page, path = "/servers") {
	await page.goto(path);
	await page.waitForLoadState("networkidle");
	// Off the sidebar: it opens over the list while the pointer is on it.
	await page.mouse.move(1000, 400);
	const gift = page.getByRole("dialog").getByRole("button", {
		name: /^(OK|Next)$/i,
	});
	await expect(async () => {
		if (await gift.isVisible()) {
			await gift.click();
		}
		await expect(list(page).first()).toBeVisible({ timeout: 1000 });
	}).toPass();
}

test("a star saves to the account, leads the list and shows on another device", async ({
	browser,
}) => {
	const { api, context, monitor, page } = await openSession(browser, "user");
	await clear(api);
	await openList(page);
	const row = list(page).last();
	const name = await nameOf(row);
	expect(name).toBeTruthy();
	expect(await first(page)).not.toBe(name);

	await row.getByRole("button", { name: "Add to favourites" }).click();
	await expect.poll(() => first(page)).toBe(name);
	await expect(
		list(page).first().getByRole("button", { name: "Remove from favourites" })
	).toBeVisible();
	await expect.poll(async () => (await saved(api)).length).toBe(1);

	// The filter keeps only it, and a reload keeps the filter.
	await page.getByRole("button", { name: /^Favourites/ }).click();
	await expect(list(page)).toHaveCount(1);
	await expect(page).toHaveURL(/favourites=1/);
	await page.reload();
	await expect(list(page)).toHaveCount(1);

	// Another device of the same account: the same star.
	const phone = await browser.newContext({
		baseURL: BASE_URL,
		hasTouch: true,
		isMobile: true,
		storageState: await context.storageState(),
		viewport: PHONE,
	});
	const other = await phone.newPage();
	await routeDemoCdn(other);
	await openList(other);
	await expect.poll(() => first(other)).toBe(name);
	const star = list(other)
		.first()
		.getByRole("button", { name: "Remove from favourites" });
	const box = await star.boundingBox();
	expect(box?.width).toBeGreaterThanOrEqual(44);
	expect(box?.height).toBeGreaterThanOrEqual(44);
	await star.tap();
	await expect.poll(() => saved(api)).toEqual([]);
	await phone.close();

	// Back here it is gone after a refresh, and the empty list says why.
	await page.reload();
	await expect(page.getByText("No favourites yet")).toBeVisible();
	await page.getByRole("button", { name: "Show all servers" }).click();
	await expect(list(page).first()).toBeVisible();
	expect(monitor.hydration).toEqual([]);
	await context.close();
});

test("signed out, the star is the Steam sign-in and comes back here", async ({
	browser,
}) => {
	const context = await browser.newContext({ baseURL: BASE_URL });
	const page = await context.newPage();
	await routeDemoCdn(page);
	await page.goto("/servers");
	const star = list(page)
		.first()
		.getByRole("link", { name: "Sign in to add to favourites" });
	await expect(star).toHaveAttribute("href", /steam\/sign-in.*servers/);
	await expect(page.getByRole("button", { name: /^Favourites/ })).toHaveCount(
		0
	);
	await context.close();
});

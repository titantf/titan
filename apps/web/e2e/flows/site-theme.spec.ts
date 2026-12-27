// Site themes (#1784) as a player has them. The Theme menu lists the ones they
// own beside the free themes. A page comes with the worn one in its first
// bytes, on a new device too, so the normal look never flashes. A theme moves
// like any item: put on the Market or given away, it is off the website.
import { execFileSync } from "node:child_process";
import { join } from "node:path";

import type { SiteThemeId } from "@hype/contracts/site-themes";
import {
	type BrowserContext,
	expect,
	type Locator,
	type Page,
	test,
} from "@playwright/test";

import { BASE_URL, ROLE_USERS, WEB_DIR } from "../env";
import { type Api, clearRewards, clickUntil, openSession } from "./helpers";

const THEME = /<html[^>]*\sdata-site-theme="([^"]*)"/;
const PAGES = ["/", "/activity", "/shop", "/market", "/inventory/me", "/items"];
const OWN_COLORS = /<html[^>]*\sstyle="[^"]*--mine-/;
const FREE = ["Light", "Dark", "Navy", "Classic Titan"];
const MANN_CO = "site-mann-co";
const DRAWING_BOARD = "site-drawing-board";
/** A design as the Theme designer sends it. */
const OWN = {
	look: {
		day: {
			button: "#1d6a4a",
			card: "#e4f1ea",
			page: "#f4faf7",
			text: "#10241b",
		},
		motion: "none",
		night: {
			button: "#7cc7ff",
			card: "#1d2530",
			page: "#10161e",
			text: "#ecf2f8",
		},
		pieces: {},
		scene: { id: "autumn", kind: "drawn" },
	},
	name: "E2E website",
};

/** Gives a demo user one copy of every theme (src/scripts/test-site-theme.ts). */
function giveThemes(user: string): Record<SiteThemeId, string> {
	const out = execFileSync(
		"bun",
		["src/scripts/test-site-theme.ts", "--user", user],
		{
			cwd: join(WEB_DIR, "..", "server"),
			encoding: "utf8",
			env: { ...process.env, HYPE_TEST_SESSIONS: "true" },
		}
	);
	return JSON.parse(out.trim().split("\n").at(-1) ?? "");
}

/** The page the server sends, before any code of it runs. */
async function sentPage(context: BrowserContext, path: string) {
	const answer = await context.request.get(path, {
		headers: { accept: "text/html" },
	});
	expect(answer.status(), path).toBe(200);
	return answer.text();
}

const sentTheme = async (context: BrowserContext, path: string) =>
	THEME.exec(await sentPage(context, path))?.[1] ?? null;

/**
 * Waits until the menu of `item` stopped moving in. A click on a moving item
 * makes Playwright try again with a scroll of the whole page, which takes the
 * menu away from under the mouse and so closes the Theme menu.
 */
const menuAtRest = (item: Locator) =>
	expect
		.poll(() =>
			item.evaluate((element) => {
				const menu = element.closest("[role=menu]");
				// Its scroll fade follows the scroll and so never ends.
				return (
					menu !== null &&
					!menu.hasAttribute("data-starting-style") &&
					!menu.getAnimations().some((a) => a instanceof CSSTransition)
				);
			})
		)
		.toBe(true);

/** Opens the Theme menu under the player's name. */
async function openThemeMenu(page: Page) {
	const row = page.getByRole("menuitem", { exact: true, name: "Theme" });
	await clickUntil(
		page
			.getByRole("button", { name: /^Account/ })
			.filter({ visible: true })
			.first(),
		row
	);
	await menuAtRest(row);
	await row.click();
	await menuAtRest(
		page.getByRole("menuitemradio", { exact: true, name: "Light" })
	);
}

const wear = async (api: Api, itemId: string | null) =>
	expect(
		(await api.send("PUT", "/api/flair/equip", { itemId, kind: "siteTheme" }))
			.status
	).toBe(200);

const mine = async (api: Api) =>
	(
		await api.get<{ equipped: { siteTheme?: string }; owned: string[] }>(
			"/api/flair/mine"
		)
	).body;

// Both change the look of the same player: one after the other.
test.describe.configure({ mode: "default" });

test("a theme from the Theme menu is in the first bytes of every page (#1784)", async ({
	browser,
}) => {
	giveThemes(ROLE_USERS.mod);
	const { api, context, page } = await openSession(browser, "mod");
	await clearRewards(api);
	await wear(api, null);
	await page.goto("/shop");
	const root = page.locator("html");
	await expect(root).not.toHaveAttribute("data-site-theme");

	await openThemeMenu(page);
	const option = (name: string) =>
		page.getByRole("menuitemradio", { exact: true, name });
	for (const name of [...FREE, "No site theme"]) {
		await expect(option(name)).toBeVisible();
	}
	const saved = page.waitForResponse((r) =>
		r.url().endsWith("/api/flair/equip")
	);
	await option("Mann Co. Catalog").click();
	await expect(root).toHaveAttribute("data-site-theme", "mann-co");
	// The page came without the styles of the themes: they are there now.
	await expect(root).not.toHaveCSS("--site-paper-size", "");
	expect((await saved).status()).toBe(200);
	await context.close();

	// Another device: no look cookie, so only the account can know the theme.
	const other = await openSession(browser, "mod");
	const visitor = await openSession(browser, "user2");
	for (const path of PAGES) {
		expect(await sentTheme(other.context, path), path).toBe("mann-co");
	}
	// Nobody else gets it.
	expect(await sentTheme(visitor.context, "/shop")).toBeNull();
	// Its styles come only to who wears one (#2933), and with the page itself:
	// they are there without any code of the page.
	const still = await browser.newContext({
		baseURL: BASE_URL,
		javaScriptEnabled: false,
		storageState: await other.context.storageState(),
	});
	const stillPage = await still.newPage();
	await stillPage.goto("/shop", { waitUntil: "domcontentloaded" });
	const paper = (on: Page) =>
		on
			.locator("html")
			.evaluate((html) =>
				getComputedStyle(html).getPropertyValue("--site-paper-size").trim()
			);
	expect(await paper(stillPage)).not.toBe("");
	await still.close();
	await visitor.page.goto("/shop");
	expect(await paper(visitor.page)).toBe("");
	await wear(other.api, null);
	expect(await sentTheme(other.context, "/shop")).toBeNull();
	await other.context.close();
	await visitor.context.close();
});

test("a theme is listed, taken back and given away like any item (#1784)", async ({
	browser,
}) => {
	const copies = giveThemes(ROLE_USERS.mod);
	const owner = await openSession(browser, "mod");
	const friend = await openSession(browser, "user2");

	// The last copy on the Market: the website looks normal again. An earlier
	// run or the test above may have left more copies, so the look goes with
	// the last one.
	await wear(owner.api, MANN_CO);
	const { body } = await owner.api.get<{
		items: { id: string; name: string }[];
	}>("/api/inventory/users/me/items?category=Site+Theme&limit=120");
	const manns = body.items.filter(({ name }) => name === "Mann Co. Catalog");
	expect(manns.map(({ id }) => id)).toContain(copies["mann-co"]);
	const listings: string[] = [];
	for (const { id } of manns) {
		const listed = await owner.api.send<{ id: string }>(
			"POST",
			"/api/market/listings",
			{ inventoryItemId: id, price: "240.00" }
		);
		expect(listed.status, JSON.stringify(listed.body)).toBe(201);
		listings.push(listed.body.id);
	}
	expect((await mine(owner.api)).equipped.siteTheme).toBeUndefined();
	expect(await sentTheme(owner.context, "/shop")).toBeNull();
	for (const id of listings) {
		const back = await owner.api.send("DELETE", `/api/market/listings/${id}`);
		expect(back.status).toBe(200);
	}
	expect((await mine(owner.api)).owned).toContain(MANN_CO);

	// A gift: the friend can wear it at once.
	const url = await friend.api.get<{ partner: string; secret: string }>(
		"/api/market/trades/url"
	);
	const sent = await owner.api.send<{ id: string }>(
		"POST",
		"/api/market/trades",
		{ ...url.body, myItems: [copies["drawing-board"]] }
	);
	expect(sent.status, JSON.stringify(sent.body)).toBe(201);
	const accepted = await friend.api.send(
		"POST",
		`/api/market/trades/${sent.body.id}/accept`
	);
	expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
	await wear(friend.api, DRAWING_BOARD);
	expect(await sentTheme(friend.context, "/shop")).toBe("drawing-board");
	await wear(friend.api, null);
	await owner.context.close();
	await friend.context.close();
});

test("a design of a Titan+ member's own is worn on the whole website (#1947)", async ({
	browser,
}) => {
	const { api, context, page } = await openSession(browser, "mod");
	await clearRewards(api);
	await wear(api, null);
	const list = await api.get<{ designs: { id: string; name: string }[] }>(
		"/api/flair/designs"
	);
	// A run that failed may have left its own.
	for (const { id, name } of list.body.designs) {
		if (name === OWN.name) {
			await api.send("DELETE", `/api/flair/designs/${id}`);
		}
	}
	const made = await api.send<{ id: string }>(
		"POST",
		"/api/flair/designs",
		OWN
	);
	expect(made.status, JSON.stringify(made.body)).toBe(201);
	const design = `/api/flair/designs/${made.body.id}`;
	expect((await api.send("POST", `${design}/save`, OWN)).status).toBe(200);

	await page.goto("/shop");
	const root = page.locator("html");
	await openThemeMenu(page);
	const saved = page.waitForResponse((r) => r.url().endsWith("/wear"));
	await page
		.getByRole("menuitemradio", { exact: true, name: OWN.name })
		.click();
	await expect(root).toHaveAttribute("data-site-theme", "own");
	expect((await saved).status()).toBe(200);
	await context.close();

	// Another device: the design and its colors are in the first bytes.
	const other = await openSession(browser, "mod");
	const visitor = await openSession(browser, "user2");
	for (const path of PAGES) {
		const html = await sentPage(other.context, path);
		expect(THEME.exec(html)?.[1], path).toBe("own");
		expect(html, path).toMatch(OWN_COLORS);
	}
	expect(await sentPage(visitor.context, "/shop")).not.toMatch(OWN_COLORS);

	// One press goes back to the normal look, and deleting it does too.
	await other.page.goto("/shop");
	await openThemeMenu(other.page);
	const off = other.page.waitForResponse((r) =>
		r.url().endsWith("/api/flair/equip")
	);
	await other.page
		.getByRole("menuitemradio", { exact: true, name: "No site theme" })
		.click();
	await expect(other.page.locator("html")).not.toHaveAttribute(
		"data-site-theme"
	);
	expect((await off).status()).toBe(200);
	const again = await other.api.send("POST", `${design}/wear`, {
		places: ["site"],
	});
	expect(again.status).toBe(200);
	expect(await sentTheme(other.context, "/shop")).toBe("own");
	expect((await other.api.send("DELETE", design)).status).toBe(200);
	expect(await sentTheme(other.context, "/shop")).toBeNull();
	await other.context.close();
	await visitor.context.close();
});

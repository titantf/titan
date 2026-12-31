// UX sweep regressions (r4/ux): command palette, landmarks + skip link,
// phone-width wallet, dailies, activity copy, tab strips, inline form
// validation, coinflip lobby and server header semantics.
import { type Browser, expect, type Page, test } from "@playwright/test";

import { BASE_URL, storageStateFor } from "../env";
import { routeDemoCdn } from "../fixtures";
import { quietNetwork } from "../quiet-network";
import { loadSeedIds } from "../routes";
import { openSession } from "./helpers";

test.describe.configure({ mode: "default" });

const ERROR_BOUNDARY = "Something went wrong";

async function settle(page: Page) {
	await quietNetwork(page, 5000);
	await page.waitForTimeout(300);
}

async function phoneSession(browser: Browser) {
	const context = await browser.newContext({
		baseURL: BASE_URL,
		hasTouch: true,
		isMobile: true,
		storageState: storageStateFor("user"),
		viewport: { height: 844, width: 390 },
	});
	const page = await context.newPage();
	await routeDemoCdn(page);
	return { context, page };
}

test("command palette opens by click and by Control+K without hitting the error boundary", async ({
	browser,
}) => {
	const { context, page } = await openSession(browser, "user");
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	await page.goto("/forum");
	await settle(page);

	await page.getByRole("button", { name: /^Search/ }).click();
	const input = page.getByPlaceholder(/^Search the whole site/);
	await expect(input).toBeVisible();
	await input.fill("dailies");
	await expect(
		page.getByRole("option", { name: /^Dailies/ }).first()
	).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(input).toBeHidden();

	await page.keyboard.press("Control+k");
	await expect(input).toBeVisible();
	await input.fill("zzz-nothing");
	await expect(
		page.getByRole("option", { name: /^See all results for/ })
	).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(input).toBeHidden();

	await expect(page.getByText(ERROR_BOUNDARY)).toHaveCount(0);
	expect(errors.filter((m) => m.includes("subscribe"))).toEqual([]);
	await context.close();
});

test("one <main> landmark, the banner outside it, and a working skip link", async ({
	browser,
}) => {
	const { context, page } = await openSession(browser, "user");
	for (const route of ["/", "/forum"]) {
		await page.goto(route);
		await settle(page);
		await expect(page.locator("main"), route).toHaveCount(1);
		await expect(page.locator("main").getByRole("banner"), route).toHaveCount(
			0
		);
	}
	await page.goto("/forum");
	await settle(page);
	await page.locator("body").focus();
	await page.keyboard.press("Tab");
	const skip = page.getByRole("link", { name: "Skip to content" });
	await expect(skip).toBeFocused();
	await expect(skip).toBeVisible();
	await page.keyboard.press("Enter");
	await expect(page.locator("main#main-content")).toBeFocused();
	await context.close();

	const admin = await openSession(browser, "admin");
	await admin.page.goto("/admin");
	await settle(admin.page);
	await expect(admin.page.locator("main")).toHaveCount(1);
	await expect(
		admin.page.getByRole("link", { name: "Skip to content" })
	).toHaveCount(1);
	await admin.context.close();
});

test("wallet: the labelled chip opens the leather wallet; tiles in the account sheet at phone width", async ({
	browser,
}) => {
	const desktop = await openSession(browser, "user");
	await desktop.page.goto("/forum");
	await settle(desktop.page);
	// The chip names every figure and opens the leather wallet (#968).
	const chip = desktop.page.getByTestId("balances");
	await expect(chip).toHaveAccessibleName(
		/^Open wallet\. Credits: .+, Gems: .+, Lucky coins: .+$/
	);
	// From the keyboard: the chip sits in the rail, which opens on focus.
	await chip.press("Enter");
	const wallet = desktop.page.getByRole("dialog", { name: "Wallet" });
	const head = wallet.getByRole("button", { name: /^Pull out Gems card, / });
	await expect(head).toBeVisible();
	await head.press("Enter");
	await expect(
		wallet.getByRole("button", { name: /^Tuck away Gems card, / })
	).toHaveAttribute("aria-expanded", "true");
	await desktop.page.keyboard.press("Escape");
	await expect(head).toHaveAttribute("aria-expanded", "false");
	await desktop.context.close();

	const { context, page } = await phoneSession(browser);
	await page.goto("/forum");
	await settle(page);
	await expect(page.getByTestId("balances")).toBeHidden();
	// The avatar in the bar opens the drawer, its account row the sheet.
	await page.getByRole("button", { name: /^Menu and account/ }).click();
	await page
		.getByRole("dialog", { name: "Sidebar" })
		.getByRole("button", { name: /^Account / })
		.click();
	// The account sheet's head shows the wallet as three named tiles.
	const list = page.getByTestId("balance-tiles");
	await expect(list).toBeVisible();
	await expect(list).toContainText("Credits");
	await expect(list).toContainText("Gems");
	await expect(list).toContainText("Lucky coins");
	await context.close();
});

test("dailies: Claim only on manual tasks; weekly rows say In progress / Collected", async ({
	browser,
}) => {
	const { context, page } = await openSession(browser, "user");
	await page.goto("/dailies");
	await settle(page);
	const rows = page
		.locator("li")
		.filter({ has: page.getByRole("link", { name: "Go" }) });
	const automatic = await rows.count();
	for (let i = 0; i < automatic; i += 1) {
		await expect(
			rows.nth(i).getByRole("button", { name: "Claim" })
		).toHaveCount(0);
	}
	// "Visit the website" and "Steam group" are the only manual dailies.
	expect(
		await page.getByRole("button", { name: "Claim" }).count()
	).toBeLessThanOrEqual(2);
	await expect(page.getByText(/^Open$/)).toHaveCount(0);
	await context.close();
});

test("home activity never shows internal type keys", async ({ page }) => {
	await routeDemoCdn(page);
	await page.goto("/");
	await settle(page);
	const text = await page.locator("main").innerText();
	expect(text).not.toMatch(
		/Events daily raid|Challenges community (started|completed)|Casino (safe|lottery|giveaway) /
	);
});

test("phone width: the first profile tab is reachable (scroller starts left)", async ({
	browser,
}) => {
	const ids = loadSeedIds();
	const steamId =
		ids.people.find((p) => p.key === "u06")?.steamId ??
		ids.routes["u/[steamId]"];
	const { context, page } = await phoneSession(browser);
	await page.goto(`/u/${steamId}`);
	await settle(page);
	// The tabs are links: each has an address of its own.
	const first = page
		.getByRole("navigation", { name: "Profile" })
		.getByRole("link", { exact: true, name: "Activity" });
	await expect(first).toBeVisible();
	const box = await first.boundingBox();
	expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
	await context.close();
});

test("forms explain an empty submission inline (aria-invalid, focus, enabled submit)", async ({
	browser,
}) => {
	const { context, page } = await openSession(browser, "user");

	await page.goto("/tickets/new");
	await settle(page);
	await page.getByRole("button", { name: "Open ticket" }).click();
	await expect(page.locator("#ticket-category")).toHaveAttribute(
		"aria-invalid",
		"true"
	);
	await expect(page.locator("#ticket-category")).toBeFocused();
	await expect(page.locator("#ticket-subject")).toHaveAttribute(
		"aria-invalid",
		"true"
	);
	await expect(page.locator("#ticket-subject-error")).toHaveText(
		"This field is required."
	);
	await page.locator("#ticket-subject").fill("Help");
	await expect(page.locator("#ticket-subject")).not.toHaveAttribute(
		"aria-invalid",
		"true"
	);
	// The text stays in the tab: a refresh does not lose it (#2064).
	await page.reload();
	await expect(page.locator("#ticket-subject")).toHaveValue("Help");

	await page.goto("/forum/new");
	await settle(page);
	const create = page.getByRole("button", { name: "Create thread" });
	await expect(create).toBeEnabled();
	await create.click();
	await expect(page.locator("#thread-title")).toHaveAttribute(
		"aria-invalid",
		"true"
	);
	await expect(page.locator("#thread-title")).toBeFocused();
	await expect(page.getByText("Enter a title.")).toBeVisible();
	await expect(page.getByText("Write the thread content.")).toBeVisible();

	await page.goto("/maps");
	await settle(page);
	await page.getByRole("button", { name: "Request", exact: true }).click();
	await expect(page.locator("#map-type")).toHaveAttribute(
		"aria-invalid",
		"true"
	);
	await expect(page.locator("#map-type")).toBeFocused();
	await expect(page.locator("#map-name-error")).toHaveText(
		"This field is required."
	);
	await expect(page.locator("#map-reason")).toHaveAttribute(
		"aria-invalid",
		"true"
	);
	await context.close();
});

test("coinflip lobby counts open and closed flips; server h1 holds only the name", async ({
	browser,
}) => {
	const { context, page } = await openSession(browser, "user2");
	await page.goto("/arcade/coinflips");
	await settle(page);
	await expect(
		page.getByRole("region", { exact: true, name: "Open" })
	).toContainText(/^Open\d+/);

	const slug = loadSeedIds().routes["servers/[slug]"];
	if (slug) {
		await page.goto(`/servers/${encodeURIComponent(slug)}`);
		await settle(page);
		await expect(page.locator("h1")).not.toContainText(/Online|Offline/);
	}
	await context.close();
});

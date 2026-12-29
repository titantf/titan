// The Weapondex and the page of a weapon (#4586): signed in with a weapon a
// robot dropped, and signed out, on a phone, an iPad and a desktop.
import { expect, type Locator, type Page, test } from "@playwright/test";

import { ROLE_USERS } from "../env";
import { giveWeapons, liveModels } from "../flows/kept-weapons";
import { DESKTOP, PHONE, shoot } from "../new-marks/kit";
import { enter } from "./kit";

const TABLET = { height: 1180, width: 820 };
const SIZES = [PHONE, TABLET, DESKTOP];
const SLOW = { timeout: 30_000 };
const PATH = "/weapons";
const FILTERS = /filters/i;
const MANY = /^\d{3} weapons$/;

const picture = (page: Page, name: string, at?: Locator) =>
	shoot(page, name, SIZES, { at, suite: "design-proof" });

/** Nothing on the page is wider than the screen. */
async function expectFits(page: Page) {
	for (const size of SIZES) {
		await page.setViewportSize(size);
		const extra = await page.evaluate(
			() =>
				document.documentElement.scrollWidth -
				document.documentElement.clientWidth
		);
		expect(extra, `wider than ${size.width}`).toBeLessThanOrEqual(0);
	}
	await page.setViewportSize(DESKTOP);
}

/** The picture of a weapon stays inside its card (#5036). */
async function expectPictureInCard(page: Page) {
	for (const size of SIZES) {
		await page.setViewportSize(size);
		const extra = await panel(page, "Preview").evaluate(
			(card) => card.scrollWidth - card.clientWidth
		);
		expect(extra, `out of its card at ${size.width}`).toBeLessThanOrEqual(0);
	}
	await page.setViewportSize(DESKTOP);
}

const cards = (page: Page): Locator =>
	page.getByRole("region", { name: "All weapons" }).getByRole("listitem");
const results = (page: Page): Locator =>
	page.getByRole("region", { name: "Results" }).getByRole("listitem");
const panel = (page: Page, name: string): Locator =>
	page.getByRole("region", { exact: true, name });

async function openList(page: Page, query = "") {
	await page.goto(`${PATH}${query}`);
	await expect(page.locator("main h1").first()).toHaveText("Weapondex", SLOW);
}

async function openWeapon(page: Page, slug: string, name: string) {
	await page.goto(`${PATH}/${slug}`);
	await expect(page.locator("main h1").first()).toHaveText(name, SLOW);
}

test("Weapondex: the list and its filters", async ({ browser }) => {
	test.setTimeout(420_000);
	giveWeapons(ROLE_USERS.user);
	const { page } = await enter(browser, "user");
	await liveModels(page);

	await openList(page);
	await expect(panel(page, "Your weapons")).toBeVisible(SLOW);
	await expect(page.getByText(MANY).first()).toBeVisible(SLOW);
	await picture(page, "weapondex-top");
	await picture(page, "weapondex-cards", cards(page).nth(12));
	await expectFits(page);

	await openList(page, "?found=yes");
	await expect(results(page).first()).toBeVisible(SLOW);
	await picture(page, "weapondex-found");

	await openList(page, "?q=nothing-like-this");
	await expect(page.getByText("No weapon matches")).toBeVisible(SLOW);

	// A map asks the server which weapons its robots carry.
	await openList(page, "?map=mvm_coaltown");
	await expect(results(page).first()).toBeVisible(SLOW);
	await picture(page, "weapondex-one-map");

	// On a phone the choices are in a drawer from the bottom.
	await page.setViewportSize(PHONE);
	await openList(page);
	await page.getByRole("button", { name: FILTERS }).first().click();
	await expect(page.getByRole("dialog")).toBeVisible(SLOW);
	await shoot(page, "weapondex-drawer", [PHONE], { suite: "design-proof" });
});

test("Weapondex: the page of a weapon", async ({ browser }) => {
	test.setTimeout(420_000);
	giveWeapons(ROLE_USERS.user);
	const { page } = await enter(browser, "user");
	await liveModels(page);

	await openWeapon(page, "minigun", "Minigun");
	await expect(panel(page, "Your copies")).toBeVisible(SLOW);
	await picture(page, "weapon-page-top");
	await picture(page, "weapon-page-ways", panel(page, "How to get it"));
	await picture(page, "weapon-page-stats", panel(page, "Random stats"));
	const robots = page.getByRole("list", { name: "Robots that carry it" });
	await expect(robots.getByRole("listitem").first()).toBeVisible(SLOW);
	await picture(
		page,
		"weapon-page-robots",
		robots.getByRole("listitem").first()
	);
	await expectFits(page);

	// A weapon only robots have is never shown as one to get (#3279).
	await openList(page, "?source=robots");
	const never = results(page).filter({ hasText: "Not obtainable" }).first();
	await never.getByRole("link").click();
	await expect(panel(page, "Robots that carry it")).toBeVisible(SLOW);
	await expect(page.getByText("Not obtainable").first()).toBeVisible();
	await expect(panel(page, "How to get it")).toHaveCount(0);
	await picture(page, "weapon-page-robots-only");
	await expectPictureInCard(page);
	await expectFits(page);
});

test("Weapondex: signed out", async ({ browser }) => {
	test.setTimeout(240_000);
	const guest = await browser.newContext({ viewport: DESKTOP });
	const page = await guest.newPage();
	await liveModels(page);
	await openList(page);
	await expect(
		page.getByText("Sign in to see which weapons you have found.")
	).toBeVisible(SLOW);
	await picture(page, "weapondex-guest");
	await openWeapon(page, "scattergun", "Scattergun");
	await picture(page, "weapon-page-guest");
	await guest.close();
});

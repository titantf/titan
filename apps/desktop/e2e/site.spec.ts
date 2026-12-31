// titan.tf pages inside the launcher (pages/site.tsx), such as a profile. The
// native view is a plain box here (src/lib/mock-site.ts), placed the same way.
// The Feed is the launcher's own page now: feed.spec.ts.
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

import { open, playMenu, seriousViolations, watch } from "./helpers";

const view = (page: Page) => page.locator("[data-mock-site]");
const title = (page: Page) => page.getByRole("heading", { level: 1 });

test("a site page sits beside the sidebar and closes on leaving", async ({
	page,
}) => {
	const problems = watch(page);
	await open(page, "site/activity", ["no-auto-update", "signed-in"]);
	await expect(title(page)).toHaveText("Home");
	await expect(view(page)).toBeVisible();
	await expect(view(page)).toHaveText("titan.tf/activity");
	const box = await view(page).boundingBox();
	const side = await page.locator("#app-sidebar").boundingBox();
	expect(box && side && box.x >= side.x + side.width).toBe(true);
	expect(box && Math.round(box.y + box.height)).toBe(600);
	expect(box && Math.round(box.x + box.width)).toBe(900);
	expect(await seriousViolations(page)).toEqual([]);

	await page.getByRole("button", { name: /^Account menu for /u }).click();
	await page.getByRole("menuitem", { name: "Settings" }).click();
	await expect(view(page)).toHaveCount(0);
	expect(problems).toEqual([]);
});

test("Servers in PLAY's menu is titan.tf's Play page, also from an old link (#944, #1505)", async ({
	page,
}) => {
	const problems = watch(page);
	await open(page, "settings", ["no-auto-update"]);
	// Not a row of the list: it is in the menu of the PLAY button.
	await expect(
		page
			.getByRole("navigation", { name: "Pages" })
			.getByRole("button", { exact: true, name: "Servers" })
	).toHaveCount(0);
	const play = page
		.locator("#app-sidebar")
		.getByRole("button", { name: "Play Team Fortress 2" });
	const servers = playMenu(page).getByRole("button", { name: /^Servers/u });
	await play.click();
	await expect(servers).not.toHaveAttribute("aria-current", "page");
	await servers.click();
	await expect(title(page)).toHaveText("Play");
	await expect(view(page)).toHaveText("titan.tf/servers");
	await expect(page).toHaveURL(/#site\/servers$/u);
	await expect(servers).toHaveCount(0);

	await page.goto("/?mock=no-auto-update,signed-in#servers");
	await expect(title(page)).toHaveText("Play");
	await expect(view(page)).toHaveText("titan.tf/servers");
	await expect(page).toHaveURL(/#site\/servers$/u);
	await play.click();
	await expect(servers).toHaveAttribute("aria-current", "page");
	expect(problems).toEqual([]);
});

test("a profile opens inside the launcher, and Back returns", async ({
	page,
}) => {
	await open(page, "settings", ["no-auto-update", "signed-in"]);
	await page.getByRole("button", { name: /^Account menu for /u }).click();
	await page.getByRole("menuitem", { name: "Profile" }).click();
	await expect(title(page)).toHaveText("Scrap Baron's Profile");
	await expect(view(page)).toHaveText(/^titan\.tf\/u\/\d{17}$/u);
	await page.getByRole("button", { exact: true, name: "Back" }).click();
	await expect(title(page)).toHaveText("Settings");
	await expect(view(page)).toHaveCount(0);
});

test("the page makes room for menus and for Customise", async ({ page }) => {
	await open(page, "site/activity", ["no-auto-update", "signed-in"]);
	await expect(view(page)).toBeVisible();
	await page.getByRole("button", { name: /^Account menu for /u }).click();
	await expect(page.getByRole("menuitem", { name: "Settings" })).toBeVisible();
	await expect(view(page)).toBeHidden();
	await page.keyboard.press("Escape");
	await expect(view(page)).toBeVisible();
});

test("the page ends above the update prompt", async ({ page }) => {
	await open(page, "site/activity", ["no-auto-update", "update-ready"]);
	const prompt = page.getByRole("region", { name: "Update ready" });
	await expect(prompt).toBeVisible();
	await expect(view(page)).toBeVisible();
	await expect
		.poll(async () => {
			const [box, card] = await Promise.all([
				view(page).boundingBox(),
				prompt.boundingBox(),
			]);
			return box && card ? box.y + box.height < card.y : false;
		})
		.toBe(true);
});

test("offline: the launcher says so and tries again", async ({ page }) => {
	await open(page, "site/activity", ["no-auto-update", "site-offline"]);
	await expect(page.getByRole("alert")).toContainText("Can't reach titan.tf");
	await expect(view(page)).toBeHidden();
	await expect(
		page.getByRole("button", { name: "Open in browser" })
	).toBeDisabled();
	await page.getByRole("button", { name: "Try again" }).click();
	await expect(page.getByRole("alert")).toContainText("Can't reach titan.tf");
	expect(await seriousViolations(page)).toEqual([]);
});

test("a reload without a connection says so, and the same page comes back by itself (#6166)", async ({
	page,
}) => {
	await open(page, "site/activity", ["no-auto-update", "site-lost"]);
	await expect(title(page)).toHaveText("Home");
	await expect(view(page)).toBeVisible();
	const opens = await view(page).getAttribute("data-mock-opens");
	await page.getByRole("button", { name: "Reload" }).click();
	await expect(page.getByRole("alert")).toContainText("Can't reach titan.tf");
	await expect(view(page)).toBeHidden();
	await page.getByRole("button", { name: "Try again" }).click();
	await expect(page.getByRole("alert")).toContainText("Can't reach titan.tf");
	await expect(view(page)).toBeHidden();

	await page.evaluate(() =>
		(window as unknown as { siteBack: () => void }).siteBack()
	);
	await expect(view(page)).toBeVisible({ timeout: 15_000 });
	await expect(page.getByRole("alert")).toHaveCount(0);
	// The page the player was on, not a new start at the first one.
	await expect(view(page)).toHaveAttribute("data-mock-opens", opens ?? "");
});

test("a page sent elsewhere ends with Try again", async ({ page }) => {
	await open(page, "site/activity", ["no-auto-update", "site-redirect"]);
	await expect(page.getByRole("alert")).toContainText("This page didn't open");
	await expect(view(page)).toBeHidden();
	await expect(
		page.getByRole("button", { name: "Open in browser" })
	).toBeDisabled();
	await page.getByRole("button", { name: "Try again" }).click();
	await expect(page.getByRole("alert")).toContainText("This page didn't open");
	expect(await seriousViolations(page)).toEqual([]);
});

test("Sign in on the page starts the launcher's own sign-in", async ({
	page,
}) => {
	await open(page, "site/activity", ["no-auto-update", "site-sign-in"]);
	await expect(
		page.getByText("Continue signing in in your browser")
	).toBeVisible();
	await expect(
		page.getByRole("button", { name: /^Account menu for /u })
	).toBeVisible();
});

test("Sign in on the page that is never finished says so", async ({ page }) => {
	await page.clock.install();
	await open(page, "site/activity", [
		"no-auto-update",
		"site-sign-in",
		"sign-in-waits",
	]);
	await expect(
		page.getByText("Continue signing in in your browser")
	).toBeVisible();
	await page.clock.fastForward("10:01");
	await expect(page.getByText("Sign-in timed out. Try again.")).toBeVisible();
});

test("Connect on the page joins a listed server at once", async ({ page }) => {
	await open(page, "site/activity", ["no-auto-update", "site-join"]);
	const root = page.locator("html");
	await expect(root).toHaveAttribute("data-mock-joined", "203.0.113.10:27015");
	await expect(page.getByRole("alertdialog")).toHaveCount(0);
});

test("a join that never starts TF2 says so (#1457)", async ({ page }) => {
	await open(page, "site/activity", [
		"no-auto-update",
		"site-join",
		"join-stuck",
	]);
	await expect(page.getByText("TF2 hasn't started yet.")).toBeVisible();
	expect(await seriousViolations(page)).toEqual([]);
});

test("a link to a server that isn't listed asks first", async ({ page }) => {
	await open(page, "site/activity", ["no-auto-update", "site-join-other"]);
	const root = page.locator("html");
	const question = page.getByRole("alertdialog");
	await expect(question).toContainText("Join this server?");
	await expect(question).toContainText("198.51.100.7:27015");
	await expect(view(page)).toBeHidden();
	expect(await seriousViolations(page)).toEqual([]);
	await expect(root).not.toHaveAttribute("data-mock-joined");
	await question.getByRole("button", { name: "Don't join" }).click();
	await expect(question).toHaveCount(0);
	await expect(view(page)).toBeVisible();
	await expect(root).not.toHaveAttribute("data-mock-joined");

	await page.getByRole("button", { name: "Reload" }).click();
	await question.getByRole("button", { exact: true, name: "Join" }).click();
	await expect(root).toHaveAttribute("data-mock-joined", "198.51.100.7:27015");
});

test("Windows 10: the edges resize the window and stay clear of the page", async ({
	page,
}) => {
	await open(page, "site/activity", ["no-auto-update", "caption-custom"]);
	await expect(page.locator("[data-resize-edge]")).toHaveCount(8);
	await expect(view(page)).toBeVisible();
	const box = await view(page).boundingBox();
	expect(box && Math.round(box.x + box.width)).toBe(894);
	expect(box && Math.round(box.y + box.height)).toBe(594);
});

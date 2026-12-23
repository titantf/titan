// Collections on the Downloads page (#1542): one card per game mode with its
// maps and its models and sounds, only the missing parts installed, the
// question before one is removed, and the other half suggested once.
import { expect, type Page, test } from "@playwright/test";

import { open, seriousViolations, watch } from "./helpers";

const shots = process.env.PLAY_SHOTS;
const THEMES = ["light", "dark"] as const;
const ALL = ["collections", "no-auto-update"];
const MAPS_ONLY = ["collection-maps", "no-auto-update"];
const THREE_PARTS = /^Collection · 3 parts/u;
const MVM_BAR = /^Mann vs Machine: /u;
const HAVE_MAPS = "You have the maps. Get the models and sounds too?";

test.use({ viewport: { height: 860, width: 1180 } });

const shot = async (page: Page, name: string) => {
	if (shots) {
		await expect(page.locator("#splash")).toHaveCount(0);
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${shots}/1542-${name}.png` });
	}
};

const useTheme = (page: Page, theme: string) =>
	page.addInitScript((value) => localStorage.setItem("theme", value), theme);

const button = (page: Page, name: string) =>
	page.getByRole("button", { exact: true, name });
const modes = (page: Page) => page.getByRole("region", { name: "Game modes" });
const inside = (page: Page) =>
	page.getByRole("region", { name: "What's inside" });
const title = (page: Page, name: string) =>
	page.getByRole("heading", { exact: true, level: 1, name });
const suggestion = (page: Page) =>
	page.getByRole("region", { name: "Suggestion for Slender Fortress" });

for (const theme of THEMES) {
	test(`${theme}: a card per game mode, and a page with its parts`, async ({
		page,
	}) => {
		const problems = watch(page);
		await useTheme(page, theme);
		await open(page, "downloads", ALL);
		await expect(modes(page).getByText(THREE_PARTS)).toBeVisible();
		await expect(modes(page).getByText("2 of 3 installed")).toBeVisible();
		await expect(button(page, "Slender Fortress: install")).toBeEnabled();
		await expect(button(page, "Freak Fortress: more")).toBeVisible();
		// Its parts are inside, not on the list a second time.
		await expect(button(page, "Mann vs Machine Maps: details")).toHaveCount(0);
		await modes(page).scrollIntoViewIfNeeded();
		await shot(page, `${theme}-list`);
		expect(await seriousViolations(page)).toEqual([]);

		for (const [name, file] of [
			["Slender Fortress", "not-installed"],
			["Mann vs Machine", "partly"],
			["Freak Fortress", "installed"],
		] as const) {
			await button(page, `${name}: details`).click();
			await expect(title(page, name)).toBeVisible();
			await expect(inside(page)).toBeVisible();
			await shot(page, `${theme}-${file}`);
			expect(await seriousViolations(page)).toEqual([]);
			await page.locator(".dl-back").click();
			await expect(title(page, "Downloads")).toBeVisible();
		}
		expect(problems).toEqual([]);
	});

	test(`${theme}: the other half is suggested once`, async ({ page }) => {
		await useTheme(page, theme);
		await open(page, "downloads", MAPS_ONLY);
		await expect(suggestion(page)).toContainText(HAVE_MAPS);
		await expect(suggestion(page)).toContainText("840 MB");
		await shot(page, `${theme}-suggestion`);
		expect(await seriousViolations(page)).toEqual([]);
		await button(page, "Don't suggest this again").click();
		await expect(suggestion(page)).toHaveCount(0);
		await page.reload();
		await expect(modes(page).getByText("1 of 2 installed")).toBeVisible();
		await expect(suggestion(page)).toHaveCount(0);
	});
}

test("Get the rest installs only the missing part", async ({ page }) => {
	await open(page, "downloads", ALL);
	await button(page, "Mann vs Machine: get the rest").click();
	await expect(page.getByText("Installing 1 pack")).toBeVisible();
	await expect(page.getByRole("progressbar", { name: MVM_BAR })).toBeVisible();
	await expect(button(page, "Mann vs Machine: more")).toBeVisible({
		timeout: 30_000,
	});
	await button(page, "Mann vs Machine: details").click();
	await expect(inside(page).getByText("Installed")).toHaveCount(3);
});

test("a part shows its collection and leads back to it", async ({ page }) => {
	await open(page, "downloads/maps-mvm", ALL);
	await expect(
		page.getByRole("heading", { name: "Part of Mann vs Machine" })
	).toBeVisible();
	// Installed through its collection: no second install.
	await expect(button(page, "Install")).toHaveCount(0);
	await page.locator(".dl-back").click();
	await expect(title(page, "Mann vs Machine")).toBeVisible();
	await expect(button(page, "Machine Attacks Maps: install")).toBeEnabled();
});

test("uninstalling a collection asks first and takes its parts away", async ({
	page,
}) => {
	await open(page, "downloads/collection-freak-fortress", ALL);
	await button(page, "Uninstall").click();
	const question = page.getByRole("alertdialog");
	await expect(question).toContainText("Uninstall Freak Fortress?");
	await expect(question).toContainText(
		"Removes Freak Fortress, Versus Saxton Hale"
	);
	await question.getByRole("button", { name: "Uninstall" }).click();
	await expect(question).toHaveCount(0);
	await expect(button(page, "Install")).toBeEnabled();
	await expect(button(page, "Versus Saxton Hale: install")).toBeEnabled();
});

test("getting the suggested half installs it", async ({ page }) => {
	await open(page, "downloads", MAPS_ONLY);
	await button(page, "Slender Fortress: get the other part").click();
	await expect(suggestion(page)).toHaveCount(0);
	await expect(button(page, "Slender Fortress: more")).toBeVisible({
		timeout: 30_000,
	});
});

// #684: GameBanana's TF2 mods in the launcher, against the browser mock
// (src/lib/mock-gamebanana.ts). PLAY_SHOTS saves screenshots for the issue.
import { expect, type Page, test } from "@playwright/test";

import { open, seriousViolations, watch } from "./helpers";

const shots = process.env.PLAY_SHOTS;
const LIST = "downloads/mods";
const CALM = ["no-auto-update"];
const SMILEY = "smiley class portraits";

async function shot(page: Page, name: string) {
	if (!shots) {
		return;
	}
	await expect(page.locator("#splash")).toHaveCount(0);
	await page.waitForTimeout(400);
	await page.screenshot({ path: `${shots}/684-${name}.png` });
}

/** The page and every row of it fit the window. */
const fits = (page: Page) =>
	page.evaluate(
		() => document.documentElement.scrollWidth <= window.innerWidth
	);

const search = (page: Page) =>
	page.getByRole("searchbox", { name: "Search GameBanana" });
const card = (page: Page, name: string) =>
	page.getByRole("button", { name: `${name}: details` });
const button = (page: Page, name: string) =>
	page.getByRole("main").getByRole("button", { exact: true, name });

test("from Downloads to a mod and back: search, category and order stay", async ({
	page,
}) => {
	const problems = watch(page);
	await open(page, "downloads", CALM);
	await page
		.getByRole("button", { name: "HUDs and mods: browse GameBanana" })
		.click();
	await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mods");
	await expect(card(page, SMILEY)).toBeVisible();

	await page.getByRole("combobox", { name: "Category" }).click();
	await page.getByRole("option", { name: "Sounds" }).click();
	await expect(card(page, "Old Radio Lines")).toBeVisible();
	await expect(card(page, SMILEY)).toHaveCount(0);

	await search(page).fill("smiley");
	await expect(card(page, SMILEY)).toBeVisible();
	await card(page, SMILEY).click();
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(SMILEY);
	await expect(page).toHaveURL(/#downloads\/mods\/25900$/u);

	await page.goBack();
	await expect(page).toHaveURL(/#downloads\/mods$/u);
	await expect(search(page)).toHaveValue("smiley");
	await page.goForward();
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(SMILEY);
	await button(page, "Mods").click();
	await search(page).fill("");
	await expect(page.getByRole("combobox", { name: "Category" })).toContainText(
		"Sounds"
	);
	await expect(card(page, "Old Radio Lines")).toBeVisible();
	await button(page, "Downloads").click();
	await expect(page.getByRole("heading", { level: 1 })).toHaveText("Downloads");
	expect(problems).toEqual([]);
});

test("the list says who made a mod, loads more and has an empty state", async ({
	page,
}) => {
	await open(page, LIST, CALM);
	const smiley = page.locator(".dl-card").filter({ hasText: SMILEY });
	await expect(smiley).toContainText("therealdeal594 · GUIs");
	await expect(smiley).toContainText("753 downloads · CC BY-NC-ND 4.0");
	// Downloads and its own cards stay mounted behind the list.
	const cards = page.locator(".dl-card:visible");
	await expect(cards).toHaveCount(24);
	await button(page, "Load more").click();
	await expect(cards).toHaveCount(26);
	await expect(button(page, "Load more")).toHaveCount(0);
	await search(page).fill("zzz");
	await expect(
		page.getByText('GameBanana has no TF2 mod called "zzz".')
	).toBeVisible();
});

const view = (page: Page, name: "Compact" | "Grid" | "List") =>
	page.getByRole("button", { exact: true, name: `${name} view` });

for (const [name, item] of [
	["List", ".dl-row"],
	["Compact", ".dl-tile"],
] as const) {
	test(`${name}: a mod installs, can be cancelled and says so`, async ({
		page,
	}) => {
		const problems = watch(page);
		await open(page, LIST, CALM);
		await view(page, name).click();
		await expect(view(page, name)).toHaveAttribute("aria-pressed", "true");
		await expect(page.locator(`${item}:visible`)).toHaveCount(24);
		await expect(page.locator(".dl-card:visible")).toHaveCount(0);
		const row = page.locator(`${item}:visible`).filter({ hasText: SMILEY });
		await expect(row).toContainText("therealdeal594 · GUIs");
		await expect(row).toHaveAttribute("data-team", /^(?:red|blu|grn)$/u);

		await button(page, `Install ${SMILEY}`).click();
		await expect(
			row.getByRole("progressbar", { name: /smiley class portraits/u })
		).toBeVisible();
		await button(page, `Cancel ${SMILEY}`).click();
		await button(page, `Install ${SMILEY}`).click();
		const installed =
			name === "List"
				? row.getByText("Installed", { exact: true })
				: row.getByRole("img", { name: "Installed" });
		await expect(installed).toBeVisible({ timeout: 15_000 });
		await expect(button(page, `Install ${SMILEY}`)).toHaveCount(0);

		await open(page, LIST, [...CALM, "gamebanana-update"]);
		await expect(row).toContainText("Update");
		await card(page, SMILEY).click();
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(SMILEY);
		expect(problems).toEqual([]);
	});
}

test("the view, the category and the order are kept after a restart", async ({
	page,
}) => {
	await open(page, LIST, CALM);
	await view(page, "Compact").click();
	await page.getByRole("combobox", { name: "Category" }).click();
	await page.getByRole("option", { name: "Sounds" }).click();
	await page.getByRole("combobox", { name: "Sort by" }).click();
	await page.getByRole("option", { name: "Newest" }).click();
	await expect(card(page, "Old Radio Lines")).toBeVisible();

	await page.reload();
	await expect(card(page, "Old Radio Lines")).toBeVisible();
	await expect(view(page, "Compact")).toHaveAttribute("aria-pressed", "true");
	await expect(page.locator(".dl-tile:visible").first()).toBeVisible();
	await expect(page.getByRole("combobox", { name: "Category" })).toContainText(
		"Sounds"
	);
	await expect(page.getByRole("combobox", { name: "Sort by" })).toContainText(
		"Newest"
	);
	// Downloads keeps a view of its own.
	await button(page, "Downloads").click();
	await expect(view(page, "Grid")).toHaveAttribute("aria-pressed", "true");
});

test("mod 25900 installs with one click, then turns off and is removed", async ({
	page,
}) => {
	await open(page, `${LIST}/25900`, CALM);
	await button(page, "Install").click();
	await expect(
		page.getByRole("progressbar", { name: /smiley class portraits/u })
	).toBeVisible();
	await shot(page, "installing");
	await expect(page.getByText(`${SMILEY} is installed.`)).toBeVisible({
		timeout: 15_000,
	});
	await button(page, "Turn off").click();
	await expect(button(page, "Turn on")).toBeVisible();
	await button(page, "Turn on").click();
	await expect(button(page, "Turn off")).toBeVisible();

	await open(page, `${LIST}/25900`, [...CALM, "gamebanana-update"]);
	await button(page, "Update").click();
	await expect(button(page, "Update")).toHaveCount(0, { timeout: 15_000 });
	await button(page, "Remove").click();
	const question = page.getByRole("alertdialog");
	await expect(question).toContainText(`Remove ${SMILEY}`);
	// Polled: the window is see-through while it fades in.
	await expect
		.poll(() => seriousViolations(page, "[role=alertdialog]"))
		.toEqual([]);
	await question.getByRole("button", { name: "Remove" }).click();
	await expect(button(page, "Install")).toBeVisible();
	await expect(page.getByText(`Removed ${SMILEY}.`)).toBeVisible();
});

test("a download can be cancelled", async ({ page }) => {
	await open(page, LIST, CALM);
	await page
		.getByRole("button", { exact: true, name: `Install ${SMILEY}` })
		.click();
	await page
		.getByRole("button", { exact: true, name: `Cancel ${SMILEY}` })
		.click();
	await expect(
		page.getByRole("button", { exact: true, name: `Install ${SMILEY}` })
	).toBeVisible();
});

test("one of several looks is picked, and a clash is said first", async ({
	page,
}) => {
	await open(page, `${LIST}/501`, CALM);
	await button(page, "Install").click();
	const question = page.getByRole("alertdialog");
	await expect(question).toContainText("Pick one");
	await expect(question).toContainText(
		"australium-rocket has 4 of the same files"
	);
	await question.getByRole("radio", { name: /Gold/u }).check();
	await expect(question.getByRole("radio", { name: /Red/u })).not.toBeChecked();
	expect(await seriousViolations(page, "[role=alertdialog]")).toEqual([]);
	await shot(page, "pick");
	await question.getByRole("button", { name: "Install" }).click();
	await expect(
		page.getByText("Team Colour Rockets is installed.")
	).toBeVisible();
});

test("a HUD's settings files stay out unless ticked, and the other HUD makes room", async ({
	page,
}) => {
	await open(page, `${LIST}/502`, CALM);
	await button(page, "Install").click();
	const question = page.getByRole("alertdialog");
	await expect(question).toContainText("toonhud is turned off");
	await expect(
		question.getByRole("checkbox", { name: /settings files/u })
	).not.toBeChecked();
	await shot(page, "hud-question");
	await question.getByRole("button", { name: "Cancel" }).click();
	await expect(question).toHaveCount(0);
	await expect(button(page, "Install")).toBeVisible();
	await button(page, "Install").click();
	await question.getByRole("button", { name: "Install" }).click();
	await expect(
		page.getByText("Quiet Menu HUD is installed. Turned off: toonhud.")
	).toBeVisible();
	await page.evaluate(() => {
		window.location.hash = "huds";
	});
	await expect(
		page.getByRole("region", { name: "In use: Quiet Menu HUD" })
	).toContainText("From GameBanana");
	await shot(page, "huds");
});

test("a file GameBanana hasn't cleared can't be installed", async ({
	page,
}) => {
	await open(page, `${LIST}/503`, CALM);
	const files = page.getByRole("region", { name: "Files" });
	await expect(files).toContainText("hasn't cleared this file as safe");
	await expect(files.getByRole("button", { name: /^Install /u })).toHaveCount(
		1
	);
	await button(page, "Pick a file").click();
	await expect(files).toBeInViewport();
	await files.getByRole("button", { name: /^Install /u }).click();
	await expect(page.getByText("Crisp Hitsounds is installed.")).toBeVisible({
		timeout: 15_000,
	});
});

test("while TF2 runs the window waits, then installs", async ({ page }) => {
	await open(page, `${LIST}/25900`, [...CALM, "tf2-running"]);
	await button(page, "Install").click();
	const question = page.getByRole("alertdialog");
	await expect(question).toContainText("TF2 is running");
	await expect(
		question.getByRole("button", { name: "Waiting for TF2 to close" })
	).toBeDisabled();
	await page.evaluate(() =>
		(window as unknown as { closeTf2: () => void }).closeTf2()
	);
	await question
		.getByRole("button", { exact: true, name: "Install" })
		.click({ timeout: 15_000 });
	await expect(page.getByText(`${SMILEY} is installed.`)).toBeVisible({
		timeout: 15_000,
	});
});

test("GameBanana is down: one plain message, and Retry brings it all back", async ({
	page,
}) => {
	await open(page, LIST, [...CALM, "gamebanana-down"]);
	const alert = page.getByRole("main").getByRole("alert");
	await expect(alert).toContainText("Mods didn't load");
	await expect(alert).toContainText("GameBanana can't be reached right now.");
	await shot(page, "down");
	await alert.getByRole("button", { name: "Retry" }).click();
	await expect(card(page, SMILEY)).toBeVisible();
	await page.getByRole("combobox", { name: "Category" }).click();
	await expect(page.getByRole("option", { name: "Skins" })).toBeVisible();
});

test("Installations shows its name, its author and the update", async ({
	page,
}) => {
	await open(page, "custom", [...CALM, "gamebanana-update"]);
	const row = page.getByRole("row").filter({ hasText: SMILEY });
	await expect(row).toContainText("by therealdeal594, from GameBanana");
	// Its name is whole in the smallest window too, beside its three buttons.
	for (const [width, height] of [
		[1280, 800],
		[1024, 768],
		[900, 600],
	] as const) {
		await page.setViewportSize({ height, width });
		const cut = await row
			.getByText(SMILEY, { exact: true })
			.evaluate((el) => el.scrollWidth > el.clientWidth);
		expect(cut, `the name at ${width}`).toBe(false);
		await shot(page, `installations-${width}`);
	}
	await row.getByRole("button", { name: `Update ${SMILEY}` }).click();
	await expect(page.getByText(`${SMILEY} is installed.`)).toBeVisible({
		timeout: 15_000,
	});
	await expect(
		row.getByRole("button", { name: `Update ${SMILEY}` })
	).toHaveCount(0);
	await row.getByRole("button", { name: `${SMILEY}: its page` }).click();
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(SMILEY);
});

test("an update that runs can't be started twice", async ({ page }) => {
	await open(page, "custom", [...CALM, "gamebanana-update"]);
	const row = page.getByRole("row").filter({ hasText: SMILEY });
	const update = row.getByRole("button", { name: `Update ${SMILEY}` });
	await update.click();
	await expect(update).toHaveAttribute("aria-busy", "true");
	await expect(page.getByText(`${SMILEY} is installed.`)).toBeVisible({
		timeout: 15_000,
	});
	await expect(update).toHaveCount(0);
});

for (const theme of ["dark", "light"] as const) {
	for (const [width, height] of [
		[1280, 800],
		[1024, 768],
		[900, 600],
	] as const) {
		test(`${theme} ${width}: the list and a mod's page fit and read well`, async ({
			page,
		}) => {
			await page.setViewportSize({ height, width });
			await page.addInitScript(
				(value) => localStorage.setItem("theme", value),
				theme
			);
			await open(page, LIST, CALM);
			await expect(card(page, SMILEY)).toBeVisible();
			expect(await fits(page)).toBe(true);
			expect(await seriousViolations(page)).toEqual([]);
			await shot(page, `list-${theme}-${width}`);
			for (const name of ["List", "Compact"] as const) {
				await view(page, name).click();
				await expect(view(page, name)).toHaveAttribute("aria-pressed", "true");
				expect(await fits(page)).toBe(true);
				expect(await seriousViolations(page)).toEqual([]);
				await shot(page, `${name.toLowerCase()}-${theme}-${width}`);
			}
			await card(page, SMILEY).click();
			await expect(page.getByRole("heading", { level: 1 })).toHaveText(SMILEY);
			expect(await fits(page)).toBe(true);
			expect(await seriousViolations(page)).toEqual([]);
			await shot(page, `mod-${theme}-${width}`);
		});
	}
}

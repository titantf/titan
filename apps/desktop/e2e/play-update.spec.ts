// Outdated packs are updated before TF2 starts (#1442): PLAY and Home say
// which one and how far, TF2 starts by itself afterwards, and Play now skips
// the update.
import { expect, type Page, test } from "@playwright/test";

import { open, playMenu, seriousViolations, startTf2, watch } from "./helpers";

const shots = process.env.PLAY_SHOTS;

const shot = async (page: Page, name: string) => {
	if (shots) {
		await expect(page.locator("#splash")).toHaveCount(0);
		await page.screenshot({ path: `${shots}/1442-${name}.png` });
	}
};

const sidebar = (page: Page) =>
	page.getByRole("complementary", { name: "Sidebar" });
const state = (page: Page) => sidebar(page).getByRole("status");
const hero = (page: Page) =>
	page.getByRole("region", { exact: true, name: "Play" });

for (const theme of ["light", "dark"] as const) {
	test(`${theme}: PLAY shows the update, Play now skips it`, async ({
		page,
	}) => {
		const problems = watch(page);
		await page.addInitScript(
			(value) => localStorage.setItem("theme", value),
			theme
		);
		await open(page, "home", ["no-auto-update", "signed-in", "tf2-updating"]);
		await startTf2(page);
		await expect(state(page)).toHaveText("Updating");
		await expect(
			hero(page).getByRole("heading", { name: "Updating" })
		).toBeVisible();
		await expect(hero(page).getByText("45% · Titan Core")).toBeVisible();
		await shot(page, `${theme}-updating`);
		expect(await seriousViolations(page)).toEqual([]);
		await sidebar(page)
			.getByRole("button", { name: "Updating 45% · Titan Core" })
			.click();
		const now = playMenu(page).getByRole("button", { name: /^Play now/u });
		await expect(now).toContainText("Skips the update");
		await page.waitForTimeout(400);
		await shot(page, `${theme}-menu`);
		expect(await seriousViolations(page, "[role=dialog]")).toEqual([]);
		await now.click();
		await expect(state(page)).toHaveText("Playing");
		expect(problems).toEqual([]);
	});
}

test("TF2 starts by itself once the packs are updated", async ({ page }) => {
	await open(page, "home", ["no-auto-update", "tf2-updates"]);
	await hero(page).getByRole("button", { exact: true, name: "Play" }).click();
	await expect(
		hero(page).getByRole("button", { name: "Play now" })
	).toBeVisible();
	await expect(state(page)).toHaveText("Playing", { timeout: 10_000 });
	await expect(
		hero(page).getByRole("button", { name: "Play now" })
	).toHaveCount(0);
});

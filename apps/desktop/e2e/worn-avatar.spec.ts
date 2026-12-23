// #1604: a player's picture wears the same hat, frame and streak fire on every
// page of the launcher. Browser mock, as in desktop.spec.ts. WORN_SHOTS saves
// screenshots for the issue.
import { expect, type Locator, type Page, test } from "@playwright/test";

import { open, watch } from "./helpers";

const shots = process.env.WORN_SHOTS;
const DRESSED = ["signed-in", "no-auto-update", "worn-look"];
const ME = "u76561198000000000";
const KIWI = "u76561198000000001";

const shot = async (page: Page, name: string) => {
	if (shots) {
		await expect(page.locator("#splash")).toHaveCount(0);
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${shots}/1604-launcher-${name}.png` });
	}
};

const worn = (within: Locator, owner: string) =>
	within.locator(`.flair-avatar[data-flair-owner="${owner}"]`).first();

/** The hat and the fire are drawn. */
async function expectDressed(picture: Locator) {
	await expect(picture.locator(".flair-hat")).toBeVisible();
	await expect(picture.locator(".avatar-fire canvas")).toBeAttached();
}

/** And no edge round the picture cuts the hat. */
async function expectWhole(picture: Locator) {
	await expectDressed(picture);
	await expect(picture.locator(".flair-hat")).toBeInViewport({ ratio: 0.99 });
}

/** Chromium without a graphics card says so in the console. */
const NO_GPU = /WebGL|GL Driver|GPU stall/u;

const account = (page: Page) =>
	page.getByRole("button", { name: /^Account menu for /u });

for (const theme of ["dark", "light"] as const) {
	test(`${theme}: your picture wears your hat and fire everywhere`, async ({
		page,
	}) => {
		const problems = watch(page);
		await page.addInitScript(
			(value) => localStorage.setItem("theme", value),
			theme
		);
		await open(page, "home", DRESSED);
		await expectWhole(worn(account(page), ME));
		await expectWhole(worn(page.getByRole("main"), ME));
		await shot(page, `home-${theme}`);

		await account(page).click();
		await expectWhole(
			worn(page.locator('[data-slot="dropdown-menu-content"]'), ME)
		);
		await shot(page, `menu-${theme}`);
		await page.keyboard.press("Escape");

		await open(page, "account", DRESSED);
		await expectWhole(worn(page.getByRole("main"), ME));
		await shot(page, `account-${theme}`);

		await open(page, "chat", DRESSED);
		await page.getByRole("button", { name: "Start chatting" }).click();
		// The chat's rows bring no flair in the mock: it is read by SteamID64.
		await expectDressed(worn(page.getByRole("log"), KIWI));
		await shot(page, `chat-${theme}`);
		expect(problems.filter((text) => !NO_GPU.test(text))).toEqual([]);
	});
}

test("a hat moves nothing, and others' can be turned off", async ({ page }) => {
	const box = () =>
		account(page).locator('[data-slot="avatar"]').first().boundingBox();
	await open(page, "home", ["signed-in", "no-auto-update"]);
	const plain = await box();
	await open(page, "home", DRESSED);
	await expectDressed(worn(account(page), ME));
	await expect.poll(box).toEqual(plain);

	await open(page, "settings", DRESSED);
	await page.getByRole("switch", { name: "Show other players' flair" }).click();
	await open(page, "chat", DRESSED);
	await page.getByRole("button", { name: "Start chatting" }).click();
	const other = worn(page.getByRole("log"), KIWI);
	await expect(other).toBeVisible();
	await expect(other.locator(".flair-hat")).toBeHidden();
	await expectDressed(worn(account(page), ME));
});

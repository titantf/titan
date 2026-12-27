// The rounded buttons with an icon in front (issue #757): as much room left
// of the icon as right of the text.
import { expect, type Locator, type Page, test } from "@playwright/test";

import { open } from "./helpers";

const shots = process.env.SHOTS_DIR;

/** The room before the first and after the last thing in the button. */
const gaps = (button: Locator) =>
	button.evaluate((el) => {
		const box = el.getBoundingClientRect();
		const range = document.createRange();
		const edges = (node: Node) => {
			range.selectNode(node);
			return range.getBoundingClientRect();
		};
		const inside = [...el.childNodes].map(edges).filter((r) => r.width > 0);
		return {
			left: Math.min(...inside.map((r) => r.left)) - box.left,
			right: box.right - Math.max(...inside.map((r) => r.right)),
		};
	});

const expectEven = async (button: Locator) => {
	await expect(button).toBeVisible();
	await expect(button.locator("svg")).toHaveCount(1);
	await expect
		.poll(async () => {
			const { left, right } = await gaps(button);
			return Math.abs(left - right);
		})
		.toBeLessThanOrEqual(1);
};

const hero = (page: Page) =>
	page.getByRole("region", { exact: true, name: "Play" });

const shot = async (page: Page, name: string) => {
	if (shots) {
		await expect(page.locator("#splash")).toHaveCount(0);
		await page.screenshot({ path: `${shots}/757-${name}.png` });
	}
};

test.describe("even padding around icon and text", () => {
	test("Play, then Stop while TF2 runs", async ({ page }) => {
		await open(page, "home", ["no-auto-update"]);
		const play = hero(page).getByRole("button", { exact: true, name: "Play" });
		await expectEven(play);
		await expectEven(
			hero(page).getByRole("button", { name: /We Are Titan$/u })
		);
		await shot(page, "play");
		await play.click();
		await expectEven(hero(page).getByRole("button", { name: "Stop" }));
		await shot(page, "stop");
	});

	test("Choose TF2 folder", async ({ page }) => {
		await open(page, "home", ["no-auto-update", "no-tf2"]);
		await expectEven(
			hero(page).getByRole("button", { name: "Choose TF2 folder" })
		);
		await shot(page, "no-tf2");
	});

	test("Sign in, Update all and Install on the cards", async ({ page }) => {
		await open(page, "home", ["no-auto-update"]);
		const downloads = page.getByRole("region", { name: "Downloads" });
		await expectEven(
			page
				.getByRole("region", { name: "Account" })
				.getByRole("button", { name: "Sign in with Titan" })
		);
		await expectEven(downloads.getByRole("button", { name: "Update all" }));
		await open(page, "home", ["no-auto-update", "nothing-installed"]);
		await expectEven(downloads.getByRole("button", { name: "Install" }));
	});

	test("Done in the sidebar's Customise mode", async ({ page }) => {
		await open(page, "settings", ["no-auto-update"]);
		await page.getByRole("button", { name: "Customise sidebar" }).click();
		await expectEven(
			page
				.getByRole("region", { name: "Customise sidebar" })
				.getByRole("button", { name: "Done" })
		);
	});
});

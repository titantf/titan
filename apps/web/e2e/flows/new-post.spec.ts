// The plus button in the corner of every page (#1552): it opens the post
// composer, keeps a closed draft, and leaves the phone bar and chat alone.
import { expect, test } from "@playwright/test";

import { openSession } from "./helpers";

const PLUS = { name: "Write a post" } as const;

test("the plus button opens the composer and keeps a closed draft", async ({
	browser,
}) => {
	const { page } = await openSession(browser, "user");
	await page.goto("/forum");
	await page.getByRole("button", PLUS).click();
	const dialog = page.getByRole("dialog", { name: "New post" });
	const box = dialog.getByRole("textbox").first();
	await expect(box).toBeVisible();
	await box.click();
	await page.keyboard.type("Draft from the forum");
	await expect(dialog.getByRole("button", { name: "Post" })).toBeEnabled();

	await page.keyboard.press("Escape");
	await expect(dialog).toBeHidden();
	await page.getByRole("button", PLUS).click();
	await expect(dialog.getByRole("textbox").first()).toContainText(
		"Draft from the forum"
	);
});

test("on a phone it stands clear of the bar, and chat has none", async ({
	browser,
}) => {
	const { page } = await openSession(browser, "user");
	await page.setViewportSize({ height: 844, width: 390 });
	await page.goto("/forum");
	const plus = page.getByRole("button", PLUS);
	await expect(plus).toBeVisible();
	const button = await plus.boundingBox();
	const bar = await page.locator('[data-navbar-surface="bar"]').boundingBox();
	expect(button && bar).toBeTruthy();
	expect((button?.y ?? 0) + (button?.height ?? 0)).toBeLessThanOrEqual(
		bar?.y ?? 0
	);

	await page.goto("/chat");
	await expect(page.locator("main")).toBeVisible();
	await expect(plus).toHaveCount(0);
});

// `title` hints draw as the app's own tooltip (components/title-tooltips.tsx),
// not the grey system box, and the markup is unchanged once the pointer leaves.
import { expect, test } from "@playwright/test";

import { open } from "./helpers";

test("title hints show as the styled tooltip and leave the markup as it was", async ({
	page,
}) => {
	await open(page, "chat", ["signed-in"]);
	const offline = page
		.getByRole("navigation", { name: "Chat channels" })
		.getByTitle("This server is offline");
	await expect(offline).toBeVisible();
	// The same element after its title is lifted (getByTitle can't find it then).
	const item = await offline.elementHandle();

	await offline.hover();
	const tooltip = page.getByRole("tooltip");
	await expect(tooltip).toHaveText("This server is offline");
	// Lifted while shown, so the system tooltip can't appear on top.
	expect(await item?.getAttribute("title")).toBeNull();
	await expect(tooltip).toHaveCSS("opacity", "1");

	await page.mouse.move(1, 1);
	await expect(tooltip).toHaveCount(0);
	await expect(
		page
			.getByRole("navigation", { name: "Chat channels" })
			.getByTitle("This server is offline")
	).toBeVisible();
});

test("a hint below the fold still shows after the list scrolls to it", async ({
	page,
}) => {
	// No auto-update, so the rows don't move while the pointer rests.
	await open(page, "content", ["no-auto-update"]);
	// The last pack's Verify sits below the fold; hovering scrolls the list first.
	const verify = page.locator('main button[title="Verify"]').last();
	await expect(verify).toBeAttached();
	await verify.hover();
	const tooltip = page.getByRole("tooltip");
	await expect(tooltip).toHaveText("Verify");
	await expect(tooltip).toHaveCSS("opacity", "1");
});

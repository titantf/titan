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
	// The last installed pack's More sits below the fold; hovering scrolls the list first.
	const more = page.locator('main button[title="More"]').last();
	await expect(more).toBeAttached();
	await more.hover();
	const tooltip = page.getByRole("tooltip");
	await expect(tooltip).toHaveText("More");
	await expect(tooltip).toHaveCSS("opacity", "1");
});

test("a button that is off says why, and stops saying it once it is on", async ({
	page,
}) => {
	await open(page, "home", ["no-auto-update", "signed-in", "idle-starting"]);
	const tooltip = page.getByRole("tooltip");
	const play = page
		.getByRole("region", { exact: true, name: "Play" })
		.getByRole("button", { exact: true, name: "Play" });
	const connect = page
		.getByRole("region", { name: "Live servers" })
		.getByRole("button", { name: /^Connect to/u })
		.first();
	// The pointer reaches it now, but a press starts nothing (seen at the end).
	await play.click({ force: true });
	await page.mouse.move(1, 1);
	for (const button of [play, connect]) {
		await expect(button).toBeDisabled();
		await button.hover();
		await expect(tooltip).toHaveText("Stop Idle mode first");
		await expect(tooltip).toHaveCSS("opacity", "1");
	}

	// Idle mode ends with the pointer still on Connect (no real click: that
	// would move the pointer away).
	await page
		.locator("#app-sidebar")
		.getByRole("button", { exact: true, name: "Stop" })
		.dispatchEvent("click");
	await expect(connect).toBeEnabled();
	await expect(play).toBeEnabled();
	await expect(tooltip).toHaveCount(0);
	await page.mouse.move(1, 1);
	await expect(connect).not.toHaveAttribute("title", /Idle/u);
});

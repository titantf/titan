// The plus button in the corner of every page (#1552): it opens the post
// composer, keeps a closed draft, and leaves the phone bar and chat alone.
import { expect, test } from "@playwright/test";

import { me, openSession, runId } from "./helpers";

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

test("on another player's profile it writes in their guestbook", async ({
	browser,
}) => {
	const host = await me((await openSession(browser, "user2")).api);
	const { api, page } = await openSession(browser, "user");
	const writer = await me(api);
	const where = `Write in ${host.user.name}'s guestbook`;
	const words = `Nice pipes ${runId()}`;
	await page.goto(`/u/${host.profile.steamId}?tab=comments`);
	await page.getByRole("button", { exact: true, name: where }).click();
	const dialog = page.getByRole("dialog", { name: where });
	await dialog.getByRole("textbox").first().click();
	await page.keyboard.type(words);
	await dialog.getByRole("button", { exact: true, name: "Post" }).click();
	// About once a week the posting rules come first.
	const agree = page.getByRole("button", { name: "Agree and post" });
	const entry = page.locator("#profile-tabs article", { hasText: words });
	await expect(agree.or(entry)).toBeVisible();
	if (await agree.isVisible()) {
		await agree.click();
	}
	await expect(entry).toBeVisible();

	// It is a post of the writer's as well, and says whose guestbook it is in.
	await page.goto(`/u/${writer.profile.steamId}`);
	const own = page.locator("article", { hasText: words });
	await expect(own).toBeVisible();
	await expect(
		page.getByRole("link", { name: `In @${host.user.name}'s guestbook` })
	).toBeVisible();
	// The home feed does not have it.
	const feed = await api.get<{ items: { message: string }[] }>(
		"/api/social/feed?scope=users"
	);
	expect(feed.status).toBe(200);
	expect(feed.body.items.some((post) => post.message === words)).toBe(false);
});

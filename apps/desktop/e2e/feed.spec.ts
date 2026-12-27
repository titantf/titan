// The Feed (#677): the website's own feed components drawn by the launcher,
// every call through `site_api` (src/site/mock-api.ts in the browser).
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

import { open, seriousViolations, watch } from "./helpers";

const FIRST_POST = "Uber ready on the second point, who is pushing?";
const TRENDING_URL = /[?&]tab=trending#feed$/u;
const RECENT_URL = /[?&]tab=recent#feed$/u;
const card = (page: Page, text: string) =>
	page.locator("article").filter({ hasText: text });

async function shot(page: Page, name: string) {
	const shots = process.env.SHOTS_DIR;
	if (shots) {
		await page.screenshot({ path: `${shots}/677-${name}.png` });
	}
}

test("Feed is drawn by the launcher, beside the sidebar", async ({ page }) => {
	const problems = watch(page);
	await open(page, "home", ["no-auto-update", "signed-in"]);
	const nav = page.getByRole("navigation", { name: "Pages" });
	await nav.getByRole("button", { name: "Feed" }).click();
	await expect(page.getByRole("heading", { level: 1 })).toHaveText("Feed");
	await expect(page.getByText(FIRST_POST)).toBeVisible();
	await expect(page.locator("[data-mock-site]")).toHaveCount(0);
	const post = await page.getByText(FIRST_POST).boundingBox();
	const side = await page.locator("#app-sidebar").boundingBox();
	expect(post && side && post.x >= side.x + side.width).toBe(true);
	expect(await seriousViolations(page)).toEqual([]);
	expect(problems).toEqual([]);
});

for (const [width, height] of [
	[900, 600],
	[1180, 760],
	[1920, 1080],
] as const) {
	test(`${width}: title, tabs, composer and posts share one left edge`, async ({
		page,
	}) => {
		await page.setViewportSize({ height, width });
		await open(page, "feed", ["no-auto-update", "signed-in"]);
		const title = page.getByRole("heading", { level: 1 });
		const first = card(page, FIRST_POST);
		await expect(first).toBeVisible();
		await expect(page.locator("#compose")).toBeVisible();
		const words = (el: Element) => {
			const range = document.createRange();
			range.selectNodeContents(el);
			const { bottom, left, top } = range.getBoundingClientRect();
			return { bottom, left, top };
		};
		const at = await title.evaluate(words);
		const tabs = await tab(page, "For You").evaluate(words);
		const avatar = await first
			.locator("[data-slot=avatar]")
			.first()
			.boundingBox();
		// A card: its edge is what lines up, its picture sits inside.
		const compose = await page.locator("#compose").boundingBox();
		for (const left of [tabs.left, compose?.x, avatar?.x]) {
			expect(Math.abs((left ?? 0) - at.left)).toBeLessThanOrEqual(1.5);
		}
		expect(tabs.top - at.bottom).toBeGreaterThan(8);
		expect(tabs.top - at.bottom).toBeLessThan(40);
		const box = await first.boundingBox();
		expect(box?.width ?? 0).toBeGreaterThan(560);
		expect(box?.width ?? 0).toBeLessThanOrEqual(900);
		await shot(page, `wide-${width}`);
		// Scrolled, the tabs stay under the title. The few made-up posts are too
		// short to scroll in a tall window, so the feed is made longer first.
		await page
			.getByRole("region", { name: "Posts" })
			.evaluate((el: HTMLElement) => {
				el.style.minHeight = "3000px";
			});
		await page
			.locator("[data-slot='page-body']:visible")
			.evaluate((el) => el.scrollTo({ behavior: "instant", top: 400 }));
		await expect(page.locator("#compose")).not.toBeInViewport();
		const kept = await tab(page, "For You").evaluate(words);
		expect(Math.abs(kept.top - tabs.top)).toBeLessThanOrEqual(1.5);
		await shot(page, `scrolled-${width}`);
	});
}

test("signed out, the composer asks to sign in", async ({ page }) => {
	await open(page, "feed", ["no-auto-update"]);
	await expect(page.getByText(FIRST_POST)).toBeVisible();
	await expect(page.locator("#compose")).toHaveCount(0);
});

const tab = (page: Page, name: string) =>
	page
		.getByRole("tablist", { name: "Show in the feed" })
		.getByRole("tab", { name });

test("the tab stays in the address, Back returns to the one before", async ({
	page,
}) => {
	const problems = watch(page);
	await open(page, "feed", ["no-auto-update", "signed-in"]);
	await expect(tab(page, "For You")).toHaveAttribute("aria-selected", "true");
	await expect(page.getByText(FIRST_POST)).toBeVisible();

	await tab(page, "Trending").click();
	await expect(tab(page, "Trending")).toHaveAttribute("aria-selected", "true");
	await expect(page).toHaveURL(TRENDING_URL);
	await tab(page, "Recent").click();
	await expect(page).toHaveURL(RECENT_URL);

	await page.goBack();
	await expect(tab(page, "Trending")).toHaveAttribute("aria-selected", "true");
	expect(problems).toEqual([]);
	// The feed loads its menus and dialogs in quiet moments, so a reload can
	// always cut one off. Those requests are no fault of the page.
	await page.reload();
	await expect(tab(page, "Trending")).toHaveAttribute("aria-selected", "true");
	expect(problems.filter((p) => !p.endsWith("net::ERR_ABORTED"))).toEqual([]);
});

test("signed out, the feed starts at Trending", async ({ page }) => {
	await open(page, "feed", ["no-auto-update"]);
	await expect(tab(page, "Trending")).toHaveAttribute("aria-selected", "true");
	await expect(tab(page, "For You")).toHaveCount(0);
	await expect(page.getByText(FIRST_POST)).toBeVisible();
});

const filterButton = (page: Page, name = "Filter posts") =>
	page.getByRole("button", { exact: true, name });
const SAFE = ".ann:has-text('Break the safe')";

test("the filter hides kinds of posts, is kept and can be reset", async ({
	page,
}) => {
	const problems = watch(page);
	await open(page, "feed", ["no-auto-update", "signed-in"]);
	await tab(page, "Recent").click();
	await expect(page.locator(SAFE)).toHaveCount(1);

	await filterButton(page).click();
	const menu = page.getByRole("dialog", { name: "Filter posts" });
	await expect(menu).toBeVisible();
	await shot(page, "filter");
	expect(await seriousViolations(page, "[role=dialog]")).toEqual([]);
	await menu.getByRole("switch", { name: "Casino" }).click();
	await expect(page.locator(SAFE)).toHaveCount(0);
	await expect(page.getByText(FIRST_POST)).toBeVisible();

	// The menu stays open for the next switch.
	await menu.getByRole("button", { name: "Casino" }).click();
	await menu.getByRole("switch", { name: "Safe Pots" }).click();
	await expect(page.locator(SAFE)).toHaveCount(1);
	await menu.getByRole("switch", { name: "Casino" }).click();
	await expect(page.locator(SAFE)).toHaveCount(0);
	await page.keyboard.press("Escape");
	await expect(menu).toHaveCount(0);
	await expect(filterButton(page, "Filter posts: 1 on")).toBeVisible();

	await tab(page, "Trending").click();
	await expect(filterButton(page, "Filter posts: 1 on")).toBeVisible();
	await expect(page.locator(SAFE)).toHaveCount(0);
	await filterButton(page, "Filter posts: 1 on").click();
	await menu.getByRole("button", { name: "Reset" }).click();
	await expect(page.locator(SAFE)).toHaveCount(1);
	await page.keyboard.press("Escape");
	await expect(filterButton(page)).toBeVisible();
	expect(problems).toEqual([]);
});

test("Show fewer like this hides the kind, Undo brings it back", async ({
	page,
}) => {
	const problems = watch(page);
	await open(page, "feed", ["no-auto-update", "signed-in"]);
	await tab(page, "Recent").click();
	const banner = page.locator("article").filter({ has: page.locator(SAFE) });
	await banner.getByRole("button", { name: "Post actions" }).click();
	await page.getByRole("menuitem", { name: "Show fewer like this" }).click();
	await expect(page.locator(SAFE)).toHaveCount(0);
	await expect(
		page.getByText("Hidden from your feed: Safe Pots")
	).toBeVisible();
	await shot(page, "fewer");
	await page.getByRole("button", { name: "Undo" }).click();
	await expect(page.locator(SAFE)).toHaveCount(1);
	await expect(filterButton(page)).toBeVisible();
	expect(problems).toEqual([]);
});

test("a feed with nothing left says which filters are on", async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem("titan:feed-filter", "show=giveaway");
	});
	await open(page, "feed", ["no-auto-update"]);
	await expect(page.getByText("No posts match your filters")).toBeVisible();
	await expect(page.getByText("Filters on: Only Giveaways.")).toBeVisible();
	await shot(page, "filter-empty");
	await page.getByRole("button", { name: "Reset filters" }).click();
	await expect(page.getByText(FIRST_POST)).toBeVisible();
	await expect(filterButton(page)).toBeVisible();
});

test.describe("on a phone-wide screen with touch", () => {
	test.use({ hasTouch: true, viewport: { height: 740, width: 390 } });

	test("the filter opens as a drawer that fits the screen", async ({
		page,
	}) => {
		await open(page, "feed", ["no-auto-update", "signed-in"]);
		await filterButton(page).tap();
		const drawer = page.getByRole("dialog", { name: "Filter posts" });
		await expect(drawer).toBeVisible();
		await shot(page, "filter-phone");
		await expect(
			drawer.getByRole("button", { name: "Reset" })
		).toBeInViewport();
		const box = await drawer.boundingBox();
		expect(box?.height ?? 999).toBeLessThan(740);
		await drawer.getByRole("switch", { name: "Casino" }).tap();
		await expect(drawer).toBeVisible();
		await expect(page.locator(SAFE)).toHaveCount(0);
	});
});

for (const theme of ["light", "dark"] as const) {
	test(`${theme}: like, comment and post as the launcher's account`, async ({
		page,
	}) => {
		const problems = watch(page);
		await page.addInitScript((value) => {
			localStorage.setItem("theme", value);
		}, theme);
		await open(page, "feed", ["no-auto-update", "signed-in"]);
		const first = card(page, FIRST_POST);
		await expect(first).toBeVisible();
		await shot(page, `${theme}-feed`);

		// The heart toggles; the count is a button of its own (#800).
		const like = first.getByRole("button", { exact: true, name: "Like" });
		await like.click();
		await expect(
			first.getByRole("button", { exact: true, name: "Unlike" })
		).toBeVisible();
		await expect(first.locator("[data-like-count]")).toContainText("5");

		await first.getByRole("button", { name: "Comments" }).click();
		const box = page.getByRole("textbox", { name: "Comment" });
		await box.fill("On my way with the kritz.");
		await page.getByRole("button", { name: "Post comment" }).click();
		await expect(page.getByText("On my way with the kritz.")).toBeVisible();
		await shot(page, `${theme}-comment`);
		await page.keyboard.press("Escape");

		const editor = page.locator("#compose").getByRole("textbox");
		await editor.click();
		await page.keyboard.type("Hello from the launcher");
		await page
			.locator("#compose")
			.getByRole("button", { name: "Post", exact: true })
			.click();
		// The first post of the day asks to agree to the posting rules.
		const rules = page.getByRole("dialog", { name: "Posting rules" });
		const posted = card(page, "Hello from the launcher");
		await expect(rules.or(posted)).toBeVisible();
		if (await rules.isVisible()) {
			await rules.getByRole("button", { name: "Agree and post" }).click();
		}
		await expect(posted).toBeVisible();
		await shot(page, `${theme}-posted`);
		expect(problems).toEqual([]);
	});
}

// The site's own posts are banners in the website's stylesheets, not bare text
// with an empty picture beside it.
for (const theme of ["light", "dark"] as const) {
	test(`${theme}: an announcement looks like it does on titan.tf`, async ({
		page,
	}) => {
		await page.addInitScript((value) => {
			localStorage.setItem("theme", value);
		}, theme);
		await open(page, "feed", ["no-auto-update"]);
		const banner = page.locator(".ann", { hasText: "Break the safe" });
		await banner.scrollIntoViewIfNeeded();
		await expect(banner).toBeVisible();
		// The feed shows the strip banner; the site rounds it to 1rem.
		await expect(banner).toHaveAttribute("data-tier", "strip");
		await expect(banner).toHaveCSS("border-radius", "16px");
		const box = await banner.boundingBox();
		expect(box?.height ?? 999).toBeLessThan(260);
		await shot(page, `${theme}-announcement`);
	});
}

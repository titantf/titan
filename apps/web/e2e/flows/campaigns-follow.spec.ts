// The campaigns follow each other in one scroll (#1860): a compact bar stays
// while a campaign's steps scroll, the next one takes over, and the list and
// the address go along. Picks, links and Back all get to the right campaign.
// The list is always in reach (#4589): beside the campaigns, on a phone behind
// the bar.
import { expect, type Page, type TestInfo, test } from "@playwright/test";

import { forceTheme, type Theme } from "../fixtures";
import { clearRewards, openSession } from "./helpers";

const SIZES = [
	{ height: 900, width: 1440 },
	{ height: 1180, width: 820 },
	{ height: 844, width: 390 },
] as const;
const THEMES: readonly Theme[] = ["light", "dark"];
const PATH = "/contracts/campaign?show=all";
/** Draws the 3D merchant without a graphics card first, which takes seconds. */
const OPEN = { timeout: 25_000 };
/** The first drawing of the 3D merchant can hold the page for this long. */
const DRAWN = { timeout: 40_000 };

/**
 * In `main`: while the page still loads, the server's copy of the campaigns can
 * wait hidden at the end of the document, beside the ones on the screen.
 */
const slot = (page: Page, id: string) =>
	page.locator(`main [data-campaign="${id}"]`);
const bar = (page: Page, id: string) =>
	slot(page, id).locator("[data-campaign-bar]");
/** The phone's bar, which opens the list. */
const phoneBar = (page: Page) => page.locator("[data-campaign-switch]");
const onPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;
/** Where a picked campaign lands: under the bar on a phone. */
const landsAt = (page: Page) => (onPhone(page) ? 72 : 16);
const topOf = (page: Page, id: string) =>
	slot(page, id).evaluate((el) => Math.round(el.getBoundingClientRect().top));
const named = (page: Page) => new URL(page.url()).searchParams.get("set");

/** The campaigns, without the two samples of the page that still loads. */
const listed = (page: Page) =>
	page.locator('main [data-campaign]:not([data-campaign^="sample-"])');

/** The campaign the list marks (the wide list, or the strip of phones). */
const marked = (page: Page) =>
	page
		.locator('nav [data-set][aria-current="true"]')
		.filter({ visible: true })
		.getAttribute("data-set");

/**
 * Turns the wheel until the campaign's top is `y` pixels down the screen. A
 * distance that depends on the layout is measured again on every try: the menu
 * folds to its icons just after the page opens, and the cards grow with it.
 */
async function wheelTo(
	page: Page,
	id: string,
	y: number | (() => Promise<number>)
) {
	const size = page.viewportSize();
	const off = async () =>
		(await topOf(page, id)) - (typeof y === "number" ? y : await y());
	await page.mouse.move((size?.width ?? 0) * 0.7, (size?.height ?? 0) / 2);
	await expect(async () => {
		await page.mouse.wheel(0, await off());
		await page.waitForTimeout(250);
		expect(Math.abs(await off())).toBeLessThanOrEqual(3);
	}).toPass(DRAWN);
}

/** Where a campaign's top has to be for its full head to be gone. */
const pastHead = (page: Page, id: string) =>
	slot(page, id).evaluate((el) => {
		const head = el.querySelector("header");
		const { top } = el.getBoundingClientRect();
		return Math.round(top - (head?.getBoundingClientRect().bottom ?? 0)) - 20;
	});

/** The bar is at the very top of the screen, and only this one. */
async function expectPinned(page: Page, id: string) {
	await expect(bar(page, id)).toHaveAttribute(
		"data-campaign-bar",
		"shown",
		DRAWN
	);
	const pinned = onPhone(page) ? phoneBar(page) : bar(page, id);
	if (onPhone(page)) {
		await expect(pinned).toHaveAttribute("data-campaign-switch", "shown");
		await expect(pinned).toHaveAttribute("data-viewed", id);
		await expect(bar(page, id)).toBeHidden();
	}
	await expect(async () => {
		expect((await pinned.boundingBox())?.y).toBeCloseTo(0, 0);
	}).toPass({ timeout: 5000 });
}

/**
 * The bar over all steps, the one that stays at the top and the bar of each step
 * begin and end at the same place, whatever words and rewards are there (#5267).
 */
async function expectOneEdge(page: Page) {
	const all = await listed(page).evaluateAll((cards) =>
		cards.map((card) =>
			[
				'header [role="img"]',
				'[data-campaign-bar] span[aria-hidden="true"]',
				'ol button > span[aria-hidden="true"]',
			].flatMap((bars) =>
				[...card.querySelectorAll(bars)]
					.map((el) => el.getBoundingClientRect())
					.filter(({ width }) => width > 100)
					.map(({ left, right }) => ({ left, right }))
			)
		)
	);
	const several = all.filter((bars) => bars.length > 1);
	expect(several.length).toBeGreaterThan(0);
	for (const [first, ...others] of several) {
		for (const { left, right } of others) {
			expect(Math.abs(left - (first?.left ?? 0))).toBeLessThanOrEqual(1);
			expect(Math.abs(right - (first?.right ?? 0))).toBeLessThanOrEqual(1);
		}
	}
}

const drawer = (page: Page) => page.getByRole("dialog", { name: "Campaigns" });

/** The page is at its very end. */
async function toEnd(page: Page) {
	await expect(async () => {
		await page.mouse.wheel(0, 5000);
		await page.waitForTimeout(250);
		const left = await page.evaluate(
			() =>
				document.documentElement.scrollHeight -
				window.innerHeight -
				window.scrollY
		);
		expect(left).toBeLessThanOrEqual(2);
	}).toPass({ timeout: 40_000 });
}

/**
 * Picks a campaign from where the page is: one click in the list, which is
 * beside the campaigns, or on a phone two taps, the bar and the campaign.
 */
async function pick(page: Page, id: string) {
	const row = `nav [data-set="${id}"]`;
	if (onPhone(page)) {
		await expect(phoneBar(page)).toBeInViewport();
		await phoneBar(page).click();
		await expect(
			drawer(page).locator('[data-set][aria-current="true"]')
		).toBeInViewport();
		await drawer(page).locator(row).click();
		await expect(drawer(page)).toBeHidden();
		return;
	}
	const wide = page.locator(row).filter({ visible: true });
	await expect(page.locator("[data-campaign-list]")).toBeInViewport();
	await wide.click();
}

/** The list and the address name the campaign. */
async function expectAt(page: Page, id: string) {
	await expect.poll(() => marked(page)).toBe(id);
	await expect.poll(() => named(page)).toBe(id);
}

/** Sets how many bytes a second the page may load; -1 is no limit. */
async function speedOf(page: Page) {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send("Network.enable");
	return (downloadThroughput: number) =>
		cdp.send("Network.emulateNetworkConditions", {
			downloadThroughput,
			latency: 0,
			offline: false,
			uploadThroughput: -1,
		});
}

async function shoot(page: Page, info: TestInfo, name: string) {
	await page.waitForTimeout(500);
	await page.screenshot({ path: info.outputPath(`${name}.png`) });
}

for (const size of SIZES) {
	test(`campaigns follow each other in one scroll (${size.width})`, async ({
		browser,
	}, info) => {
		test.setTimeout(360_000);
		const { api, page } = await openSession(browser, "user");
		await clearRewards(api);
		await page.setViewportSize(size);
		await page.goto(PATH);
		let ids: string[] = [];
		await expect(async () => {
			ids = await listed(page).evaluateAll((all) =>
				all.map((el) => (el as HTMLElement).dataset.campaign ?? "")
			);
			expect(ids.length).toBeGreaterThan(2);
		}).toPass(OPEN);
		const [one = "", two = ""] = ids;
		const last = ids.at(-1) ?? "";
		const steps = await page.evaluate(() => window.history.length);

		// At the top: the full head, no bar, a plain address.
		await expect(bar(page, one)).toHaveAttribute("data-campaign-bar", "hidden");
		expect(named(page)).toBeNull();
		await expectOneEdge(page);

		// Mid-list its bar is pinned.
		await wheelTo(page, one, () => pastHead(page, one));
		await expectPinned(page, one);
		await expectAt(page, one);

		// The end of its card pushes the bar out, and the next one takes over.
		await wheelTo(page, two, 40);
		const end = await slot(page, one).boundingBox();
		const out = await bar(page, one).boundingBox();
		expect((out?.y ?? 0) + (out?.height ?? 0)).toBeLessThanOrEqual(
			(end?.y ?? 0) + (end?.height ?? 0) + 1
		);
		await expectAt(page, two);
		await wheelTo(page, two, () => pastHead(page, two));
		await expectPinned(page, two);
		await expectAt(page, two);
		expect(await page.evaluate(() => window.history.length)).toBe(steps);

		// A pick in the list goes there.
		await pick(page, last);
		await expectAt(page, last);
		await expect(slot(page, last)).toBeInViewport();
		expect(await page.evaluate(() => window.history.length)).toBe(steps);

		// Another one is as close from the very end of the page.
		await page.waitForTimeout(1200);
		await toEnd(page);
		await expectAt(page, last);
		await pick(page, two);
		await expect
			.poll(async () => Math.abs((await topOf(page, two)) - landsAt(page)))
			.toBeLessThanOrEqual(2);
		await expectAt(page, two);
		expect(await page.evaluate(() => window.history.length)).toBe(steps);

		// A shared link opens its campaign, and Back returns to the same place.
		await page.goto(`/contracts/campaign?show=all&set=${two}`);
		await expect
			.poll(
				async () => Math.abs((await topOf(page, two)) - landsAt(page)),
				OPEN
			)
			.toBeLessThanOrEqual(2);
		await expectAt(page, two);
		// The landing holds for a second, then the wheel is the viewer's. Its end
		// is up the screen, with the next campaign under it.
		const deep = await slot(page, two).evaluate((el) =>
			Math.round(350 - el.getBoundingClientRect().height)
		);
		expect(deep).toBeLessThan(0);
		await wheelTo(page, two, deep);
		await page.waitForTimeout(400);
		await page.evaluate(() => {
			const { next } = window as unknown as {
				next: { router: { push: (href: string) => void } };
			};
			next.router.push("/leaderboards/career");
		});
		await page.waitForURL((url) => url.pathname === "/leaderboards/career");
		await expect(page.locator("main h1").first()).toBeVisible(OPEN);
		await page.goBack();
		await expect
			.poll(async () => Math.abs((await topOf(page, two)) - deep), OPEN)
			.toBeLessThanOrEqual(4);
		await expectAt(page, two);
		await page.goForward();
		await page.waitForURL((url) => url.pathname === "/leaderboards/career");
		await page.goBack();
		await expect
			.poll(async () => Math.abs((await topOf(page, two)) - deep), OPEN)
			.toBeLessThanOrEqual(4);

		// The same when the page loads anew and slowly, behind its samples.
		await expectAt(page, two);
		await page.goto("/leaderboards/career");
		const setSpeed = await speedOf(page);
		// The code of the page, about 900 KB, does not come from the cache here.
		await setSpeed(40_000);
		await page.goBack({ waitUntil: "commit" });
		await expect
			.poll(async () => Math.abs((await topOf(page, two)) - deep), {
				timeout: 60_000,
			})
			.toBeLessThanOrEqual(4);
		await expectAt(page, two);
		await setSpeed(-1);

		// No wider than the screen.
		const over = await page.evaluate(
			() =>
				document.documentElement.scrollWidth -
				document.documentElement.clientWidth
		);
		expect(over).toBeLessThanOrEqual(0);

		// Proof pictures for the issue.
		for (const theme of THEMES) {
			const { context, page: view } = await openSession(browser, "user");
			await forceTheme(view, theme);
			await view.setViewportSize(size);
			await view.goto(PATH);
			await expect(slot(view, one)).toBeVisible(OPEN);
			await wheelTo(view, one, () => pastHead(view, one));
			await expectPinned(view, one);
			await shoot(view, info, `pinned-${size.width}-${theme}`);
			await wheelTo(view, two, 40);
			await shoot(view, info, `handover-${size.width}-${theme}`);
			await wheelTo(view, two, () => pastHead(view, two));
			await expectPinned(view, two);
			await shoot(view, info, `next-${size.width}-${theme}`);
			await toEnd(view);
			await shoot(view, info, `end-${size.width}-${theme}`);
			if (onPhone(view)) {
				await phoneBar(view).click();
				await expect(drawer(view)).toBeVisible();
				await shoot(view, info, `drawer-${size.width}-${theme}`);
			}
			await context.close();
		}
	});
}

test("the phone's list opens at the campaign in view and keeps its search", async ({
	browser,
}) => {
	test.setTimeout(180_000);
	const { api, page } = await openSession(browser, "user", { touch: true });
	await clearRewards(api);
	await page.setViewportSize({ height: 844, width: 390 });
	await page.goto(PATH);
	await expect.poll(() => listed(page).count(), OPEN).toBeGreaterThan(2);
	const [one = "", two = ""] = await listed(page).evaluateAll((all) =>
		all.map((el) => (el as HTMLElement).dataset.campaign ?? "")
	);
	// While the strip is there, there is no second way beside it.
	await expect(phoneBar(page)).toHaveAttribute(
		"data-campaign-switch",
		"hidden"
	);
	await wheelTo(page, two, 40);
	await expect(phoneBar(page)).toHaveAttribute("data-viewed", two);

	// A tap opens it with the focus on the campaign in view, not in the search,
	// where it would bring up the keyboard. The page stays where it is.
	const top = await topOf(page, two);
	await phoneBar(page).tap();
	const row = (id: string) => drawer(page).locator(`[data-set="${id}"]`);
	await expect(row(two)).toHaveAttribute("aria-current", "true");
	await expect(row(two)).toBeFocused();
	expect(await topOf(page, two)).toBe(top);
	// The arrows only move the focus.
	await page.keyboard.press("ArrowUp");
	await expect(row(one)).toBeFocused();
	expect(await topOf(page, two)).toBe(top);

	// Outside the drawer a tap closes it, and nothing has moved.
	await page.touchscreen.tap(195, 120);
	await expect(drawer(page)).toBeHidden();
	expect(await topOf(page, two)).toBe(top);
	expect(named(page)).toBe(two);

	// The search in it finds the campaign, goes there, and is still on after.
	const name = (await slot(page, two).getAttribute("aria-label")) ?? "";
	await phoneBar(page).tap();
	const search = drawer(page).getByRole("searchbox");
	await search.fill(name);
	await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe(name);
	await expect(row(two)).toBeVisible();
	await row(two).tap();
	await expect(drawer(page)).toBeHidden();
	await expect
		.poll(async () => (await slot(page, two).boundingBox())?.y ?? -1)
		.toBeGreaterThanOrEqual(56);
	expect(new URL(page.url()).searchParams.get("q")).toBe(name);
	await expect(page.getByRole("searchbox").first()).toHaveValue(name);
});

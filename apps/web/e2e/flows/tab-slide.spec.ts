// Tabs slide on a phone (#6988): the content and the mark on the active tab
// follow the finger, and a tap slides the same way. On a desktop, and for who
// wants less motion, nothing slides.
import {
	type Browser,
	type BrowserContext,
	expect,
	type Page,
	test,
} from "@playwright/test";

import { forceTheme } from "../fixtures";
import { quietNetwork } from "../quiet-network";
import { clearRewards, openSession } from "./helpers";

const PHONE = { height: 844, width: 390 };
/** Tabs of one page (`Tabs`), and tabs that each are a page (`SubNav`). */
const PANELS = "/stats";
const PAGES = "/arcade/coinflips";
const BAR = "main [data-slot=tabs-list], main [data-tab-bar]";
const LEFT_OVER =
	"[data-sliding], [data-tab-layer], [data-beside], main [style*=transform]";

interface Spot {
	x: number;
	y: number;
}

/** One finger that says when it goes down, moves and lets go. */
async function fingerOf(context: BrowserContext, page: Page) {
	const cdp = await context.newCDPSession(page);
	const send = (
		type: "touchEnd" | "touchMove" | "touchStart",
		at: Spot[] = [],
		/** When the finger did it, in seconds; now, when not given. */
		timestamp?: number
	) =>
		cdp.send("Input.dispatchTouchEvent", { timestamp, touchPoints: at, type });
	/** Slowly to `x`, `y` px from where it went down, and stays there. */
	const drag = async (from: Spot, { x = 0, y = 0 }: Partial<Spot>) => {
		const steps = 12;
		await send("touchStart", [from]);
		for (let i = 1; i <= steps; i += 1) {
			const part = i / steps;
			await send("touchMove", [{ x: from.x + x * part, y: from.y + y * part }]);
			await page.waitForTimeout(16);
		}
		await page.waitForTimeout(150);
	};
	return {
		drag,
		flick: async (from: Spot, x: number) => {
			// With times of its own, as a phone gives them: a busy test machine
			// would make it a finger that stood still before it let go.
			let time = Date.now() / 1000;
			await send("touchStart", [from], time);
			for (const part of [0.3, 0.6, 1]) {
				time += 0.016;
				await send("touchMove", [{ x: from.x + x * part, y: from.y }], time);
			}
			await send("touchEnd", [], time + 0.016);
		},
		letGo: () => send("touchEnd"),
	};
}

async function openPhone(browser: Browser) {
	const session = await openSession(browser, "user", { touch: true });
	await session.page.setViewportSize(PHONE);
	await clearRewards(session.api);
	// Keeps in mind that something slid, however short.
	await session.page.addInitScript(() => {
		new MutationObserver(() => {
			if (document.querySelector("[data-sliding]")) {
				document.documentElement.dataset.slid = "";
			}
		}).observe(document, {
			attributeFilter: ["data-sliding"],
			attributes: true,
			subtree: true,
		});
	});
	return { ...session, finger: await fingerOf(session.context, session.page) };
}

/** Where the tabs, the mark on them and their content are now. */
const look = (page: Page) =>
	page.evaluate((selector) => {
		const bar = [...document.querySelectorAll<HTMLElement>(selector)].findLast(
			(el) => el.getClientRects().length > 0
		);
		const tabs = [
			...(bar?.querySelectorAll<HTMLElement>("a[href],[role=tab]") ?? []),
		];
		const at = (el?: Element | null) => {
			const { left = 0, width = 0 } = el?.getBoundingClientRect() ?? {};
			return { left: Math.round(left), width: Math.round(width) };
		};
		const moved = [
			...document.querySelectorAll<HTMLElement>("main [style*=transform]"),
		].map((el) => new DOMMatrix(getComputedStyle(el).transform).m41);
		return {
			lit: tabs.findIndex((tab) =>
				tab.matches("[aria-current=page],[aria-selected=true]")
			),
			mark: at(bar?.querySelector("[data-tab-mark]")),
			/** The content first, then what comes beside it. */
			moved: moved.toSorted((a, b) => Math.abs(a) - Math.abs(b)),
			tabs: tabs.map(at),
			top: Math.round(bar?.getBoundingClientRect().top ?? 0),
			wide: document.documentElement.scrollWidth,
		};
	}, BAR);

/** A place on the content, under the tabs, that no sideways list covers. */
async function contentOf(page: Page): Promise<Spot> {
	const spot = await page.evaluate((selector) => {
		const bar = [...document.querySelectorAll<HTMLElement>(selector)].findLast(
			(el) => el.getClientRects().length > 0
		);
		const from = Math.max(0, bar?.getBoundingClientRect().bottom ?? 0) + 40;
		for (let y = from; y < window.innerHeight - 120; y += 12) {
			let free = true;
			let el = document.elementFromPoint(window.innerWidth / 2, y);
			if (!el?.closest("main") || el.closest("a,button,input,canvas,svg")) {
				free = false;
			}
			for (; el && free; el = el.parentElement) {
				const { overflowX } = getComputedStyle(el);
				free = !(
					(overflowX === "auto" || overflowX === "scroll") &&
					el.scrollWidth > el.clientWidth + 1
				);
			}
			if (free) {
				return { x: window.innerWidth / 2, y };
			}
		}
		return null;
	}, BAR);
	if (!spot) {
		throw new Error("no free place on the content for a finger");
	}
	return spot;
}

/** Nothing of a slide is left on the page, and tab `lit` is open. */
async function atRest(page: Page, lit: number) {
	await expect.poll(async () => (await look(page)).lit).toBe(lit);
	await expect(page.locator(LEFT_OVER)).toHaveCount(0);
	expect((await look(page)).wide).toBeLessThanOrEqual(PHONE.width);
}

const open = async (page: Page, path: string) => {
	await page.goto(path);
	await expect(page.locator(BAR).last()).toBeVisible();
	await quietNetwork(page, 5000);
	await expect.poll(async () => (await look(page)).lit).toBe(0);
};

for (const theme of ["light", "dark"] as const) {
	test(`tabs follow the finger, ${theme}`, async ({ browser }, info) => {
		test.setTimeout(120_000);
		const { context, finger, page } = await openPhone(browser);
		const shot = (name: string) =>
			page.screenshot({ path: info.outputPath(`${name}-${theme}.png`) });
		await forceTheme(page, theme);
		for (const path of [PANELS, PAGES]) {
			const kind = path === PANELS ? "panels" : "pages";
			await open(page, path);
			const before = await look(page);
			const [first, second] = before.tabs;
			const middle = await contentOf(page);
			const right = { x: PHONE.width - 60, y: middle.y };

			// A slow drag: halfway the next tab is beside, the mark on its way.
			await finger.drag(right, { x: -220 });
			const half = await look(page);
			expect(half.lit).toBe(0);
			expect(Math.min(...half.moved)).toBeLessThan(-180);
			expect(half.mark.left).toBeGreaterThan(first?.left ?? 0);
			expect(half.mark.left).toBeLessThan(second?.left ?? 0);
			await shot(`${kind}-drag`);
			await finger.letGo();
			await atRest(page, 1);
			await shot(`${kind}-next`);

			// Let go too early, it springs back.
			const again = { x: PHONE.width - 60, y: (await contentOf(page)).y };
			await finger.drag(again, { x: -90 });
			await finger.letGo();
			await atRest(page, 1);

			// A flick is short and quick.
			await finger.flick({ x: 120, y: again.y }, 110);
			await atRest(page, 0);

			// Before the first tab there is nothing: it gives way a little.
			await finger.drag({ x: 80, y: middle.y }, { x: 200 });
			const end = await look(page);
			expect(end.moved[0]).toBeGreaterThan(20);
			expect(end.moved[0]).toBeLessThan(80);
			await shot(`${kind}-end`);
			await finger.letGo();
			await atRest(page, 0);
		}
		await context.close();
	});
}

test("a tap across two tabs slides, also from a scrolled page", async ({
	browser,
}) => {
	const { context, finger, page } = await openPhone(browser);
	await open(page, PANELS);
	const tabs = page.locator(BAR).last().locator("[role=tab]");
	await tabs.nth(2).tap();
	await atRest(page, 2);
	await expect(page.locator("html[data-slid]")).toHaveCount(1);
	await tabs.nth(0).tap();
	await atRest(page, 0);

	// The last tab: the bar that scrolls sideways keeps it in view.
	const last = (await tabs.count()) - 1;
	await tabs.nth(last).tap();
	await atRest(page, last);
	await expect(tabs.nth(last)).toBeInViewport({ ratio: 0.9 });
	await finger.drag(
		{ x: PHONE.width - 60, y: (await contentOf(page)).y },
		{ x: -200 }
	);
	expect(Math.abs((await look(page)).moved[0] ?? 0)).toBeLessThan(80);
	await finger.letGo();
	await atRest(page, last);

	// New content starts at its top, with the tabs in sight.
	await open(page, PANELS);
	await page.evaluate(() => window.scrollTo(0, 900));
	await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(900);
	await finger.flick({ x: 300, y: (await contentOf(page)).y }, -130);
	await atRest(page, 1);
	expect((await look(page)).top).toBeGreaterThanOrEqual(0);
	await context.close();
});

test("a page that stays away can be left again", async ({ browser }) => {
	const { context, finger, page } = await openPhone(browser);
	// The page of the second tab never comes.
	await page.route(
		(url) => url.pathname.endsWith(`${PAGES}/history`),
		() => undefined
	);
	await open(page, PAGES);
	const tabs = page.locator(BAR).last().locator("a[href]");
	const shape = page.locator(".tab-shape");
	const ways = [
		() => tabs.nth(0).tap(),
		async () => {
			const { y } = await contentOf(page);
			await finger.flick({ x: 120, y }, 110);
		},
	];
	for (const goBack of ways) {
		await tabs.nth(1).tap();
		await expect(shape).toBeVisible();
		await page.waitForTimeout(600);
		await goBack();
		// Well before the slide gives up by itself.
		await expect(shape).toHaveCount(0, { timeout: 4000 });
		await atRest(page, 0);
		expect(new URL(page.url()).pathname).toBe(PAGES);
	}
	await context.close();
});

test("a finger that scrolls, less motion and a desktop slide nothing", async ({
	browser,
}) => {
	const { context, finger, page } = await openPhone(browser);
	await open(page, PANELS);
	const middle = await contentOf(page);
	await finger.drag(middle, { x: 30, y: -200 });
	await finger.letGo();
	expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(50);
	await atRest(page, 0);

	await page.emulateMedia({ reducedMotion: "reduce" });
	await open(page, PANELS);
	await finger.flick({ x: 300, y: (await contentOf(page)).y }, -130);
	await atRest(page, 1);

	await page.emulateMedia({ reducedMotion: "no-preference" });
	await page.setViewportSize({ height: 900, width: 1440 });
	await open(page, PANELS);
	await page.locator(BAR).last().locator("[role=tab]").nth(1).click();
	await expect.poll(async () => (await look(page)).lit).toBe(1);
	await expect(page.locator("html[data-slid]")).toHaveCount(0);
	await context.close();
});

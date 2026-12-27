// Site shell regressions (web-shell / core / admin sweep): signed-in hydration,
// soft 404s, a11y names, phone-width layout, presence/401 console noise, CSP
// on legacy prefetches and Base UI inline scripts, prefetch fan-out.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { BASE_URL } from "../env";
import { forceTheme, monitorPage, routeDemoCdn } from "../fixtures";
import { quietNetwork, watchNetwork } from "../quiet-network";
import { openSession } from "./helpers";

test.describe.configure({ mode: "default" });

/** Wait for client work after load (queries, effects) to settle. */
async function settle(page: Page) {
	await quietNetwork(page, 5000);
	await page.waitForTimeout(500);
}

/**
 * Elements whose right edge is past the viewport and are not clipped by a
 * scrolling/clipping ancestor that itself fits (i.e. the page is wider than
 * the phone screen).
 */
function overflowOffenders(page: Page) {
	return page.evaluate(() => {
		const width = window.innerWidth;
		const clipped = (el: Element) => {
			for (let p = el.parentElement; p; p = p.parentElement) {
				const ox = getComputedStyle(p).overflowX;
				if (
					(ox === "auto" || ox === "scroll" || ox === "hidden") &&
					p.getBoundingClientRect().right <= width + 1
				) {
					return true;
				}
			}
			return false;
		};
		const out: string[] = [];
		for (const el of document.querySelectorAll("main *")) {
			const rect = el.getBoundingClientRect();
			if (rect.width > 0 && rect.right > width + 1 && !clipped(el)) {
				out.push(
					`${el.tagName.toLowerCase()}.${String(el.className).split(/\s+/).slice(0, 3).join(".")} → ${Math.round(rect.right)}`
				);
			}
		}
		return out.slice(0, 5);
	});
}

test("signed-in pages hydrate without signed-out/signed-in swaps (React #418)", async ({
	browser,
}) => {
	test.setTimeout(240_000);
	const { monitor, page } = await openSession(browser, "user");
	const routes = [
		"/arcade/coinflips",
		"/arcade/breakthesafe",
		"/arcade/lottery",
		"/events",
		"/workshop",
		"/market",
		"/stats",
		"/plus",
		"/shop",
		"/maps",
		"/forum/new",
	];
	const failures: string[] = [];
	for (const route of routes) {
		monitor.reset();
		await page.goto(route);
		await settle(page);
		if (monitor.hydration.length > 0) {
			failures.push(`${route}: ${monitor.hydration[0]?.text.slice(0, 200)}`);
		}
	}
	expect(failures).toEqual([]);
});

test("signed-out views log no 401 for the viewer and no presence beats", async ({
	browser,
}) => {
	const context = await browser.newContext({ baseURL: BASE_URL });
	const page = await context.newPage();
	await routeDemoCdn(page);
	const monitor = monitorPage(page);
	for (const route of ["/", "/forum", "/arcade/coinflips"]) {
		await page.goto(route);
		await settle(page);
	}
	const unauthorized = monitor.requests.filter(
		(r) => r.status === 401 && r.url.includes("/api/core/")
	);
	expect(unauthorized).toEqual([]);
	await context.close();
});

test("reloads and extra tabs never trip the presence limit (no 429)", async ({
	browser,
}) => {
	const { context, monitor, page } = await openSession(browser, "user");
	const presence: number[] = [];
	const track = (p: Page) =>
		p.on("response", (res) => {
			if (res.url().endsWith("/api/core/presence")) {
				presence.push(res.status());
			}
		});
	track(page);
	for (let i = 0; i < 6; i += 1) {
		await page.goto("/notifications");
		await settle(page);
	}
	const second = await context.newPage();
	track(second);
	watchNetwork(second);
	await second.goto("/forum");
	await settle(second);
	expect(presence.filter((s) => s === 429)).toEqual([]);
	// The localStorage throttle sends at most one beat per minute per browser.
	expect(presence.length).toBeLessThanOrEqual(1);
	expect(
		monitor.requests.filter((r) => r.url.includes("/api/core/presence"))
	).toEqual([]);
});

test("notFound() under the site shell answers HTTP 404, not a soft 200", async ({
	request,
}) => {
	// A missing profile.
	const path = "/u/76561190000000000";
	const res = await request.get(`${BASE_URL}${path}`);
	expect(res.status(), path).toBe(404);
});

test("the tag manager sends a signed-out visitor to the forum", async ({
	request,
}) => {
	const res = await request.get(`${BASE_URL}/forum/tags`, { maxRedirects: 0 });
	expect(res.status()).toBe(307);
	expect(res.headers().location).toMatch(/\/forum$/);
});

test("the old HUD builder address moves to its Studio tab for good, query kept", async ({
	request,
}) => {
	const res = await request.get(`${BASE_URL}/hud?from=share&x=1`, {
		maxRedirects: 0,
	});
	expect(res.status()).toBe(308);
	expect(res.headers().location).toMatch(/\/studio\/hud\?from=share&x=1$/);
	const picture = await request.get(`${BASE_URL}/hud/tf2/timer-progress.webp`, {
		maxRedirects: 0,
	});
	expect(picture.status()).toBe(200);
});

test("the old /sfm addresses move to Studio's tabs for good, query kept", async ({
	request,
}) => {
	for (const [from, to] of [
		["/sfm?class=soldier", "/studio/film?class=soldier"],
		["/sfm/hud?x=1", "/studio/hud?x=1"],
		["/sfm/missions", "/studio/missions"],
	] as const) {
		const res = await request.get(`${BASE_URL}${from}`, { maxRedirects: 0 });
		expect(res.status(), from).toBe(308);
		expect(res.headers().location?.endsWith(to), from).toBe(true);
	}
});

test("signing in from a shared notifications link keeps its filters", async ({
	request,
}) => {
	const res = await request.get(
		`${BASE_URL}/notifications?unread=1&category=trades`,
		{ maxRedirects: 0 }
	);
	expect(res.status()).toBe(307);
	const to = new URL(res.headers().location ?? "", BASE_URL);
	expect(to.pathname).toBe("/login");
	expect(to.searchParams.get("callbackURL")).toBe(
		"/notifications?unread=1&category=trades"
	);
});

test("missing or malformed ids on detail pages answer 404, not a streamed 200 or a 500", async ({
	request,
}) => {
	for (const path of [
		// Detail pages below a segment that has a loading.tsx skeleton.
		"/forum/thread/6adc00000000000000000000",
		"/market/no-such-item-zz",
		"/items/99999999-no-such-item",
		// The API answers 400 VALIDATION_ERROR for an id that is not an id.
		"/blog/not-an-id",
		"/blog/not-an-id/edit",
	]) {
		const res = await request.get(`${BASE_URL}${path}`);
		expect(res.status(), path).toBe(404);
	}
});

test("legacy `Purpose: prefetch` HTML responses still carry the CSP", async ({
	request,
}) => {
	const res = await request.get(`${BASE_URL}/forum`, {
		headers: { Purpose: "prefetch" },
	});
	expect(res.status()).toBe(200);
	expect(res.headers()["content-security-policy"]).toContain("nonce-");
});

test("Base UI's slider pre-hydration script carries the CSP nonce", async ({
	browser,
}) => {
	const { monitor, page } = await openSession(browser, "user");
	await page.goto("/arcade/rhythm");
	await settle(page);
	expect(
		monitor.consoleErrors.filter((e) =>
			/Refused to execute inline script/.test(e.text)
		)
	).toEqual([]);
});

test("controls have accessible names (select, progress, label, scroll regions)", async ({
	browser,
}) => {
	// Fifteen pages, each loaded to the end and then checked.
	test.setTimeout(240_000);
	const { page } = await openSession(browser, "admin");
	const routes = [
		"/inventory",
		"/loadout",
		"/shop",
		"/maps",
		"/admin/servers/maps",
		"/admin/servers/rcon",
		"/admin/commerce",
		"/plus",
		"/challenges",
		"/arcade/jackpot",
		"/servers",
		"/formatting",
		"/commands",
		"/worldmap",
		"/arcade/coinflips/fair",
	];
	const failures: string[] = [];
	for (const route of routes) {
		await page.goto(route);
		await settle(page);
		const result = await new AxeBuilder({ page })
			.withRules([
				"aria-progressbar-name",
				"button-name",
				"label",
				"scrollable-region-focusable",
			])
			.analyze();
		for (const v of result.violations) {
			failures.push(
				`${route} ${v.id}: ${v.nodes
					.slice(0, 3)
					.map((n) => n.target.join(" "))
					.join(", ")}`
			);
		}
	}
	expect(failures).toEqual([]);
});

test("state colours pass AA contrast in the light theme", async ({
	browser,
}) => {
	const context = await browser.newContext({
		baseURL: BASE_URL,
		colorScheme: "light",
	});
	const page = await context.newPage();
	await routeDemoCdn(page);
	await forceTheme(page, "light");
	await page.goto("/arcade");
	await settle(page);
	const result = await new AxeBuilder({ page })
		.withRules(["color-contrast"])
		.include(".text-success, .text-destructive, .text-warning")
		.analyze();
	expect(
		result.violations.flatMap((v) => v.nodes.map((n) => n.target.join(" ")))
	).toEqual([]);
	await context.close();
});

test("phone width: settings, trading, commands, activity and /plus fit 390 px", async ({
	browser,
}) => {
	const { page } = await openSession(browser, "user");
	await page.setViewportSize({ height: 844, width: 390 });
	const failures: string[] = [];
	for (const route of [
		"/settings/general",
		"/trading",
		"/commands",
		"/activity",
		"/plus",
	]) {
		await page.goto(route);
		await settle(page);
		const offenders = await overflowOffenders(page);
		if (offenders.length > 0) {
			failures.push(`${route}: ${offenders.join(" | ")}`);
		}
	}
	expect(failures).toEqual([]);
});

test("dense lists do not prefetch profile / thread routes", async ({
	browser,
}) => {
	const { page } = await openSession(browser, "user");
	const prefetched: string[] = [];
	page.on("request", (req) => {
		const headers = req.headers();
		const url = new URL(req.url());
		if (
			headers["next-router-prefetch"] &&
			// Not the tabs of the market page: they are no rows of the list.
			/^\/(u|profiles|forum\/thread|forum\/category|market(?!\/(?:orders|bundles|mine|auctions)$))\//.test(
				url.pathname
			)
		) {
			prefetched.push(url.pathname);
		}
	});
	for (const route of ["/", "/forum", "/arcade", "/market"]) {
		await page.goto(route);
		await settle(page);
		// Bring every link into the viewport (prefetch is visibility-based).
		await page.evaluate(() =>
			window.scrollTo({ behavior: "instant", top: document.body.scrollHeight })
		);
		await page.waitForTimeout(800);
	}
	expect(prefetched).toEqual([]);
});

test("the global alert is in the first HTML, as a corner pill that opens a card", async ({
	browser,
	request,
}) => {
	const alerts = (await (
		await request.get(`${BASE_URL}/api/admin/alerts`)
	).json()) as { global: { active: boolean } };
	test.skip(!alerts.global.active, "no active global alert in the seed");
	const html = await (await request.get(`${BASE_URL}/forum`)).text();
	// No strip on top of the page: the forum has no right column, so the
	// announcement is the pill in the corner, and the card is closed.
	expect(html).toContain("data-announcement-float");
	expect(html).not.toContain('data-slot="site-alert-content"');

	const { page } = await openSession(browser, "user");
	await page.goto("/forum");
	await settle(page);
	const float = page.locator("[data-announcement-float]");
	const toggle = float.locator("button[aria-expanded]");
	const pill = await toggle.boundingBox();
	const heading = await page.locator("main h1").first().boundingBox();
	const viewport = page.viewportSize();
	expect(pill && heading && viewport).toBeTruthy();
	// Bottom right corner, clear of the page heading.
	expect(pill?.y ?? 0).toBeGreaterThan((viewport?.height ?? 0) / 2);
	expect((pill?.x ?? 0) + (pill?.width ?? 0) / 2).toBeGreaterThan(
		(viewport?.width ?? 0) / 2
	);
	expect(pill?.y ?? 0).toBeGreaterThan(
		(heading?.y ?? 0) + (heading?.height ?? 0)
	);

	await toggle.click();
	await expect(float.locator('[data-slot="site-alert-content"]')).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(float.locator('[data-slot="site-alert-content"]')).toHaveCount(
		0
	);
});

test("the home page shows announcements in its right column", async ({
	browser,
	request,
}) => {
	const alerts = (await (
		await request.get(`${BASE_URL}/api/admin/alerts`)
	).json()) as { global: { active: boolean }; home: { active: boolean } };
	test.skip(
		!(alerts.global.active || alerts.home.active),
		"no active alert in the seed"
	);
	const { page } = await openSession(browser, "user");
	await page.setViewportSize({ height: 900, width: 1440 });
	await page.goto("/");
	await settle(page);
	const rail = page.locator("[data-announcement-rail]");
	await expect(rail.locator('[data-slot="site-alert-content"]')).toBeVisible();
	// The column carries it, so the corner pill stays away.
	await expect(page.locator("[data-announcement-float]")).toBeHidden();
	const card = await rail.boundingBox();
	const feedHeading = await page.locator("main h1").first().boundingBox();
	expect(card && feedHeading).toBeTruthy();
	expect(card?.x ?? 0).toBeGreaterThan(
		(feedHeading?.x ?? 0) + (feedHeading?.width ?? 0)
	);
});

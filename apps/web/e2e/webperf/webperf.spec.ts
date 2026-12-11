// Web performance regressions (r5/webperf), project `webperf`:
// - CLS at phone width with 4x CPU throttling on the pages whose layout
//   shifted (late-revealed Suspense boundaries, data fetched only after
//   hydration): several fresh loads each, every one ≤ CLS_BUDGET.
// - Server-rendered first data: shop grid, notification list, profile
//   activity and inventories are in the first HTML, and the first row of item
//   art is eager + fetchpriority=high.
// - The phone drawer: no tooltip tree inside it, kept mounted after the first
//   open, and opening/re-opening stays under an interaction budget.
// - API calls per page render (X-Request-Id prefix in the API's own events):
//   no detail endpoint fetched twice (generateMetadata + page), public reads
//   (site alerts, forum categories) served from Next's data cache.
//
// Short CI mode: `E2E_WEBPERF_RUNS=1` (one load per page instead of 3).
import { existsSync, readFileSync } from "node:fs";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import type { LayoutShiftEntry } from "../checks";
import {
	CLS_BUDGET,
	cumulativeLayoutShift,
	recordLayoutShifts,
} from "../checks";
import { API_EVENTS_FILE, BASE_URL, storageStateFor } from "../env";
import { routeDemoCdn } from "../fixtures";
import { buildManifest, loadSeedIds } from "../routes";

test.describe.configure({ mode: "default" });

const POINTER_EVENT_RE = /click|pointer/u;
const RUNS = Number(process.env.E2E_WEBPERF_RUNS ?? 3);
const CPU_SLOWDOWN = 4;
/**
 * Opening the phone drawer at 4x CPU (Event Timing of the click). Before the
 * fix: 340-800 ms in total, 367-606 ms of it event processing (rebuilding the
 * nav + tooltip trees, Base UI's tabbable scan). After: ~30 ms processing,
 * ~200 ms total (the rest is paint of the drawer + blurred backdrop in
 * headless software rendering). Processing is what the code controls, so its
 * budget is tight; the total is generous for slower CI runners.
 */
const DRAWER_PROCESSING_BUDGET_MS = 120;
const DRAWER_TOTAL_BUDGET_MS = 450;

const manifest = buildManifest(loadSeedIds());
const pathOf = (pattern: string) => {
	const route = manifest.find((r) => r.pattern === pattern);
	if (!route || route.unresolved) {
		throw new Error(`no seeded path for ${pattern}`);
	}
	return route.path;
};

async function phone(
	browser: Browser,
	role: "signed-out" | "user"
): Promise<{ context: BrowserContext; page: Page }> {
	const context = await browser.newContext({
		baseURL: BASE_URL,
		hasTouch: true,
		isMobile: true,
		storageState:
			role === "user" ? storageStateFor("user") : { cookies: [], origins: [] },
		viewport: { height: 823, width: 412 },
	});
	const page = await context.newPage();
	await routeDemoCdn(page);
	const cdp = await context.newCDPSession(page);
	await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU_SLOWDOWN });
	return { context, page };
}

async function settle(page: Page) {
	await page
		.waitForLoadState("networkidle", { timeout: 10_000 })
		.catch(() => undefined);
	await page.waitForTimeout(800);
}

type Shift = LayoutShiftEntry & { sources: string[] };

const CLS_PAGES: { pattern: string; role: "signed-out" | "user" }[] = [
	{ pattern: "/workshop", role: "signed-out" },
	{ pattern: "/u/[steamId]", role: "signed-out" },
	{ pattern: "/maps", role: "signed-out" },
	{ pattern: "/shop", role: "signed-out" },
	{ pattern: "/notifications", role: "user" },
	{ pattern: "/inventory/[user]", role: "signed-out" },
	{ pattern: "/forum", role: "signed-out" },
	{ pattern: "/", role: "signed-out" },
];

for (const { pattern, role } of CLS_PAGES) {
	test(`CLS ≤ ${CLS_BUDGET} at 412px, ${CPU_SLOWDOWN}x CPU: ${pattern} (${role})`, async ({
		browser,
	}) => {
		const path = pathOf(pattern);
		const results: { cls: number; shifts: Shift[] }[] = [];
		for (let run = 0; run < RUNS; run += 1) {
			const { context, page } = await phone(browser, role);
			await page.addInitScript(recordLayoutShifts);
			await page.goto(path, { waitUntil: "load" });
			await settle(page);
			const shifts = await page.evaluate(
				() =>
					(window as unknown as { __layoutShifts?: Shift[] }).__layoutShifts ??
					[]
			);
			results.push({ cls: cumulativeLayoutShift(shifts), shifts });
			await context.close();
		}
		const worst = results.reduce((a, b) => (b.cls > a.cls ? b : a));
		test.info().annotations.push({
			description: results.map((r) => r.cls).join(", "),
			type: "CLS per run",
		});
		expect(
			worst.cls,
			`CLS per run ${results.map((r) => r.cls).join(", ")}; worst shifts ${JSON.stringify(worst.shifts)}`
		).toBeLessThanOrEqual(CLS_BUDGET);
	});
}

test("first data is server-rendered (shop, notifications, profile feed, inventory)", async ({
	browser,
}) => {
	const signedOut = await browser.newContext({ baseURL: BASE_URL });
	const user = await browser.newContext({
		baseURL: BASE_URL,
		storageState: storageStateFor("user"),
	});
	const html = async (context: BrowserContext, path: string) => {
		const res = await context.request.get(path);
		expect(res.status(), path).toBe(200);
		return res.text();
	};

	const shop = await html(signedOut, "/shop");
	// Item tiles with their art are in the HTML; the first row is eager.
	expect(shop).toMatch(
		/<img(?=[^>]*fetchpriority="high")(?=[^>]*src="\/assets\/)[^>]*>/iu
	);
	expect(shop).not.toContain("unknown.gif");

	const notifications = await html(user, "/notifications");
	expect(notifications).toMatch(/divide-y rounded-lg border[^>]*>\s*<li/u);

	// The tabs (and the activity feed in them) are in the shell, not in a
	// streamed segment revealed later (`<div hidden id="S:…">`).
	const profile = await html(signedOut, pathOf("/u/[steamId]"));
	const tabs = profile.indexOf('role="tablist"');
	const firstDeferred = profile.indexOf('<div hidden id="S:');
	expect(tabs).toBeGreaterThan(0);
	if (firstDeferred !== -1) {
		expect(tabs).toBeLessThan(firstDeferred);
	}

	const inventory = await html(signedOut, pathOf("/inventory/[user]"));
	expect(inventory).toMatch(/fetchPriority="high"/iu);

	await signedOut.close();
	await user.close();
});

interface EventTiming {
	duration: number;
	name: string;
	processing: number;
}

test("phone drawer: no tooltip tree, kept mounted, opens within budget", async ({
	browser,
}) => {
	const { context, page } = await phone(browser, "signed-out");
	await page.addInitScript(() => {
		const w = window as unknown as { __events: EventTiming[] };
		w.__events = [];
		new PerformanceObserver((list) => {
			for (const e of list.getEntries() as PerformanceEventTiming[]) {
				w.__events.push({
					duration: e.duration,
					name: e.name,
					processing: e.processingEnd - e.processingStart,
				});
			}
		}).observe({
			buffered: true,
			durationThreshold: 16,
			type: "event",
		} as PerformanceObserverInit);
	});
	await page.goto("/terms");
	await settle(page);
	const trigger = page.locator('[data-sidebar="trigger"]');
	const drawer = page.locator('[data-mobile="true"][data-sidebar="sidebar"]');
	const opens: { duration: number; processing: number }[] = [];
	// First open (lazy chunk, first mount) and two re-opens (kept mounted).
	for (let i = 0; i < 3; i += 1) {
		await page.evaluate(() => {
			(window as unknown as { __events: EventTiming[] }).__events.length = 0;
		});
		await trigger.click();
		await expect(drawer).toBeVisible();
		// Let the Event Timing entry for the click be delivered.
		await page.waitForTimeout(500);
		const events = (
			await page.evaluate(
				() => (window as unknown as { __events: EventTiming[] }).__events
			)
		).filter((e) => POINTER_EVENT_RE.test(e.name));
		opens.push({
			duration: Math.max(0, ...events.map((e) => e.duration)),
			processing: Math.max(0, ...events.map((e) => e.processing)),
		});
		// No Tooltip roots inside the phone drawer.
		await expect(drawer.locator('[data-slot="tooltip-trigger"]')).toHaveCount(
			0
		);
		await page.keyboard.press("Escape");
		await expect(drawer).toBeHidden();
		// Kept mounted (hidden), so the next open does not rebuild the nav.
		await expect(drawer).toHaveCount(1);
	}
	const summary = opens
		.map(
			(o) =>
				`${Math.round(o.duration)} ms (${Math.round(o.processing)} ms processing)`
		)
		.join(", ");
	test.info().annotations.push({
		description: summary,
		type: "drawer open (Event Timing)",
	});
	expect(
		Math.max(...opens.map((o) => o.processing)),
		`drawer opens: ${summary}`
	).toBeLessThanOrEqual(DRAWER_PROCESSING_BUDGET_MS);
	expect(
		Math.max(...opens.map((o) => o.duration)),
		`drawer opens: ${summary}`
	).toBeLessThanOrEqual(DRAWER_TOTAL_BUDGET_MS);
	await context.close();
});

interface ApiEvent {
	method?: string;
	path?: string;
	requestId?: string;
}

function apiEventsFor(prefix: string): ApiEvent[] {
	if (!existsSync(API_EVENTS_FILE)) {
		return [];
	}
	const out: ApiEvent[] = [];
	for (const line of readFileSync(API_EVENTS_FILE, "utf8").split("\n")) {
		if (!line.includes(prefix)) {
			continue;
		}
		try {
			const event = JSON.parse(line) as ApiEvent;
			if (event.requestId?.startsWith(`${prefix}.`)) {
				out.push(event);
			}
		} catch {
			// not an event line
		}
	}
	return out;
}

const DETAIL_PAGES = [
	"/blog/[id]",
	"/activity/[id]",
	"/events/[id]",
	"/workshop/[id]",
	"/votes/[id]",
	"/patches/[number]",
	"/forum/category/[id]",
	"/forum",
	"/u/[steamId]",
];

test("one API call per resource per render; public reads come from the data cache", async ({
	request,
}) => {
	test.skip(
		!existsSync(API_EVENTS_FILE),
		"needs the API event log (bun run test:e2e)"
	);
	// Warm Next's data cache for the shared public reads.
	await request.get("/forum");
	const renders: { path: string; prefix: string }[] = [];
	for (const pattern of DETAIL_PAGES) {
		const path = pathOf(pattern);
		const prefix = `webperf${Date.now().toString(36)}${renders.length}`;
		const res = await request.get(path, {
			headers: { "X-Request-Id": prefix },
		});
		expect(res.status(), path).toBe(200);
		renders.push({ path, prefix });
	}
	// The API writes its events after responding: give the tee a moment.
	await expect
		.poll(() => apiEventsFor(renders.at(-1)?.prefix ?? "").length, {
			timeout: 10_000,
		})
		.toBeGreaterThan(0);
	const problems: string[] = [];
	for (const { path, prefix } of renders) {
		const calls = apiEventsFor(prefix).map((e) => `${e.method} ${e.path}`);
		const seen = new Map<string, number>();
		for (const call of calls) {
			seen.set(call, (seen.get(call) ?? 0) + 1);
		}
		for (const [call, count] of seen) {
			if (count > 1) {
				problems.push(`${path}: ${call} ×${count}`);
			}
		}
		for (const call of calls) {
			if (
				call.includes("/api/admin/alerts") ||
				call.includes("/api/forum/categories")
			) {
				problems.push(`${path}: ${call} bypassed the data cache`);
			}
		}
	}
	expect(problems).toEqual([]);
});

// Crawl every page route (src/app/**/page.tsx) in each role × theme ×
// viewport project and record: status / redirect, console errors, hydration
// warnings, failed requests, horizontal overflow (390 px), layout shift
// (CLS ≤ 0.1 at 390 px), axe-core serious and critical violations, plus a
// full-page screenshot.
//
// Projects are defined in playwright.config.ts (`crawl-<role>-<theme>-<vp>`).
// Each visit appends a JSON line to e2e/.results/*.ndjson; scripts/e2e.ts
// merges them into crawl-results.json. Filter routes with E2E_ROUTES=<regex>.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

import AxeBuilder from "@axe-core/playwright";

import {
	CLS_BUDGET,
	classifyOutcome,
	cumulativeLayoutShift,
	ERROR_BOUNDARY_SELECTOR,
	type LayoutShiftEntry,
	measureOverflow,
	hasOverflow as overflows,
	recordLayoutShifts,
} from "./checks";
import { RESULTS_DIR, SCREENSHOT_DIR } from "./env";
import { expect, forceTheme, type Theme, test } from "./fixtures";
import { quietNetwork } from "./quiet-network";
import {
	buildManifest,
	EXPECTED,
	loadSeedIds,
	type Outcome,
	type Role,
	routeSlug,
} from "./routes";

const VIEWPORT_WIDTH = { "1440": 1440, "390": 390 } as const;

interface CrawlMeta {
	role: Role;
	theme: Theme;
	viewport: "1440" | "390";
}

const manifest = buildManifest(loadSeedIds());
const filter = process.env.E2E_ROUTES
	? new RegExp(process.env.E2E_ROUTES)
	: null;
const routes = manifest.filter((r) => !filter || filter.test(r.pattern));

/** `scripts/e2e.ts` passes ASSETS_DIR through when legacy art is available. */
const LEGACY_ASSETS_CONFIGURED = Boolean(
	process.env.ASSETS_DIR || process.env.ASSET_ORIGIN
);

/**
 * Why a failed request is expected (null = it is a finding): the page's own
 * 404 when a 404 is the expected outcome, signed-out 401s from session-aware
 * API calls, and 429s from per-user rate limits that only trip because the
 * crawl visits pages of one account in parallel (recorded, not counted),
 * /assets/*, game fonts and item files that are 404 when the run has no legacy
 * art and game data configured, the player's own TF2 loadout without a Steam
 * key, the visitor counter when its own server does not answer, and redirects
 * the browser moves to https.
 */
function expectedReason(
	issue: { failure?: string; status: number; url: string },
	role: Role,
	docUrl: string,
	outcome: Outcome
): string | null {
	if (issue.url === docUrl && issue.status === 404 && outcome === "not-found") {
		return "expected-404";
	}
	if (
		role === "signed-out" &&
		issue.status === 401 &&
		issue.url.includes("/api/")
	) {
		return "signed-out-401";
	}
	if (issue.status === 429 && issue.url.includes("/api/")) {
		return "rate-limited-during-crawl";
	}
	// Legacy item art lives outside this repository (ASSETS_DIR / ASSET_ORIGIN,
	// see README). Without either (CI), /assets/* is a 404 by design and the
	// tiles show their placeholder; with one, a missing image is a finding.
	if (
		issue.status === 404 &&
		!LEGACY_ASSETS_CONFIGURED &&
		LEGACY_PATH_RE.test(new URL(issue.url).pathname)
	) {
		return "no-legacy-assets";
	}
	// The seeded site has no Legend Hunt running, and its read is closed then.
	if (issue.status === 404 && new URL(issue.url).pathname === "/api/legends") {
		return "no-legend-hunt";
	}
	// The wishlist page of a player who keeps theirs private says so. Its read is
	// refused then.
	if (
		issue.status === 403 &&
		WISHLIST_READ_RE.test(new URL(issue.url).pathname)
	) {
		return "private-wishlist";
	}
	// What the player has equipped is read from Steam. A run without a key for
	// it (CI) answers 503, and /loadout shows the slots as empty.
	if (
		issue.status === 503 &&
		!process.env.TF2_STEAM_WEB_API_KEY &&
		new URL(issue.url).pathname === "/api/tf2/steam/me/equipped"
	) {
		return "no-steam-key";
	}
	// The page asks the browser to upgrade http (lib/csp.ts), and it does so for
	// the target of a redirect too. The test server only speaks http. A fetch
	// that was redirected (a link of a post to an old address) is listed under
	// the http address it started with.
	if (
		issue.failure?.includes("ERR_SSL_PROTOCOL_ERROR") &&
		new URL(issue.url).hostname === "localhost"
	) {
		return "https-upgrade-on-localhost";
	}
	// The visitor counter's script comes from another server. The page works
	// without it, and that server is not what this crawl tests.
	if (issue.failure && new URL(issue.url).hostname === "data.amajor.ai") {
		return "visitor-counter-unreachable";
	}
	return null;
}

/** Files that come from the asset store: art, the TF2 fonts, the item files
 * and the list of taunts. */
const LEGACY_PATH_RE =
	/^\/(?:assets\/|update\/tf2-[a-z]+\.ttf$|api\/tf2-data\/files\/(?:items-|taunts\.json$))/;

const WISHLIST_READ_RE = /^\/api\/commerce\/wishlist\/players\/\d+$/;

const RESOURCE_FAILURE_RE = /Failed to load resource: (net::\S+)/;
const RESOURCE_STATUS_RE =
	/Failed to load resource: the server responded with a status of (\d+)/;

/**
 * Runs in the page: puts every fade and slide at its end. axe read the colours
 * of a speech bubble that was still fading in. One that comes while axe looks
 * is there at once. Endless animations keep running.
 */
function endAnimations() {
	const atOnce = new CSSStyleSheet();
	atOnce.replaceSync(
		'[class*="animate-in"] { animation-duration: 1ms !important; animation-delay: 0s !important; }'
	);
	document.adoptedStyleSheets.push(atOnce);
	for (const animation of document.getAnimations()) {
		if (
			animation.timeline instanceof DocumentTimeline &&
			Number.isFinite(Number(animation.effect?.getComputedTiming().endTime))
		) {
			animation.finish();
		}
	}
}

for (const route of routes) {
	test(`${route.pattern}`, async ({ page, monitor }, testInfo) => {
		const meta = testInfo.project.metadata as CrawlMeta;
		test.skip(!meta.role, "crawl projects only");
		test.skip(route.unresolved, "no seeded id for this dynamic route");
		await forceTheme(page, meta.theme);
		await page.addInitScript(recordLayoutShifts);

		const started = Date.now();
		const response = await page.goto(route.path, { waitUntil: "load" });
		await quietNetwork(page, 8000);
		// Let effects (queries, polling) settle and late console errors land.
		await page.waitForTimeout(500);
		const loadMs = Date.now() - started;

		const finalUrl = new URL(page.url());
		const status = response?.status() ?? 0;
		const redirects: string[] = [];
		for (
			let r = response?.request().redirectedFrom();
			r;
			r = r.redirectedFrom()
		) {
			redirects.unshift(r.url());
		}
		const notFoundUi = await page
			.getByText(/this page could not be found|page not found|^404$/i)
			.first()
			.isVisible()
			.catch(() => false);
		const errorBoundary = await page
			.locator(ERROR_BOUNDARY_SELECTOR)
			.first()
			.isVisible()
			.catch(() => false);
		const { outcome, softNotFound } = classifyOutcome({
			errorBoundary,
			finalPath: finalUrl.pathname,
			notFoundUi,
			pattern: route.pattern,
			status,
		});
		const expected = EXPECTED[route.access][meta.role];
		const statusOk = status !== 0 && expected.includes(outcome);

		// Horizontal overflow (phone viewport): page wider than the layout
		// viewport, plus the widest offenders for triage. The width is passed in
		// because isMobile emulation grows window.innerWidth to the content.
		const overflow =
			meta.viewport === "390"
				? await page.evaluate(measureOverflow, VIEWPORT_WIDTH[meta.viewport])
				: null;
		const hasOverflow = overflows(overflow);

		// Layout shift during load (no input yet), e.g. a Suspense boundary
		// revealed late above server-rendered content, or a list that only
		// arrives after hydration. Checked at phone width, where it hurts most.
		const shifts = await page
			.evaluate(
				() =>
					(
						window as unknown as {
							__layoutShifts?: (LayoutShiftEntry & { sources: string[] })[];
						}
					).__layoutShifts ?? []
			)
			.catch(() => []);
		const cls = cumulativeLayoutShift(shifts);
		const clsChecked = meta.viewport === "390" && outcome === "ok";

		// axe-core: serious + critical only. axe leaves a backdrop that is fixed
		// to the window out, so on /gradient it compares the text with the page
		// colour under it. gradients.test.ts checks the text on every gradient.
		let axe: {
			help: string;
			id: string;
			impact: string;
			nodes: number;
			targets: string[];
		}[] = [];
		let axeError: string | null = null;
		if (outcome === "ok") {
			try {
				const checks = new AxeBuilder({ page });
				if (route.pattern === "/gradient") {
					checks.disableRules(["color-contrast"]);
				}
				await page.evaluate(endAnimations);
				const result = await checks.analyze();
				axe = result.violations
					.filter((v) => v.impact === "serious" || v.impact === "critical")
					.map((v) => ({
						help: v.help,
						id: v.id,
						impact: v.impact ?? "",
						nodes: v.nodes.length,
						targets: v.nodes.slice(0, 5).map((n) => n.target.join(" ")),
					}));
			} catch (error) {
				axeError = (error as Error).message.slice(0, 500);
			}
		}

		const shotDir = join(
			SCREENSHOT_DIR,
			meta.role,
			`${meta.theme}-${meta.viewport}`
		);
		mkdirSync(shotDir, { recursive: true });
		await page
			.screenshot({
				fullPage: true,
				path: join(shotDir, `${routeSlug(route.pattern)}.png`),
			})
			.catch(() => undefined);

		const docUrl = response?.url() ?? "";
		const requests = monitor.requests.map((r) => {
			const reason = expectedReason(r, meta.role, docUrl, outcome);
			return { ...r, expected: reason !== null, expectedReason: reason };
		});
		// Browser "Failed to load resource" lines mirror the failed requests:
		// they are expected exactly when that request is.
		const consoleErrors = monitor.consoleErrors.map((e) => {
			const resourceStatus = Number(RESOURCE_STATUS_RE.exec(e.text)?.[1] ?? 0);
			const failure = RESOURCE_FAILURE_RE.exec(e.text)?.[1];
			const reason =
				(resourceStatus || failure) && e.url
					? expectedReason(
							{ failure, status: resourceStatus, url: e.url },
							meta.role,
							docUrl,
							outcome
						)
					: null;
			return { ...e, expected: reason !== null, expectedReason: reason };
		});
		const record = {
			access: route.access,
			axe,
			axeError,
			cls,
			clsShifts: cls > CLS_BUDGET ? shifts.filter((x) => x.value >= 0.01) : [],
			consoleErrors,
			expectedOutcomes: expected,
			finalPath: `${finalUrl.pathname}${finalUrl.search}`,
			hydration: monitor.hydration,
			loadMs,
			outcome,
			overflow: hasOverflow ? overflow : null,
			path: route.path,
			pattern: route.pattern,
			redirects,
			requests,
			role: meta.role,
			serverRender: monitor.serverRender,
			softNotFound,
			status,
			statusOk,
			theme: meta.theme,
			viewport: meta.viewport,
		};
		mkdirSync(RESULTS_DIR, { recursive: true });
		appendFileSync(
			join(
				RESULTS_DIR,
				`${testInfo.project.name}-${testInfo.workerIndex}.ndjson`
			),
			`${JSON.stringify(record)}\n`
		);

		expect
			.soft(
				statusOk,
				`status ${status} → ${outcome}, expected ${expected.join("|")}`
			)
			.toBe(true);
		expect
			.soft(
				consoleErrors.filter((e) => !e.expected),
				"console errors"
			)
			.toEqual([]);
		expect.soft(monitor.hydration, "hydration warnings").toEqual([]);
		expect
			.soft(monitor.serverRender, "server-render failures (React #419/#441)")
			.toEqual([]);
		expect
			.soft(softNotFound, `soft 404: not-found screen served with ${status}`)
			.toBe(false);
		expect
			.soft(
				requests.filter((r) => !r.expected),
				"failed requests"
			)
			.toEqual([]);
		expect
			.soft(hasOverflow ? overflow : null, "horizontal overflow at 390px")
			.toBeNull();
		expect.soft(axe, "axe serious/critical violations").toEqual([]);
		if (clsChecked) {
			expect
				.soft(cls, `layout shift (CLS) at 390px: ${JSON.stringify(shifts)}`)
				.toBeLessThanOrEqual(CLS_BUDGET);
		}
	});
}

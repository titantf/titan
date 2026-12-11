/// <reference types="bun" />
// Unit tests for the crawl classifiers (bun test; not a Playwright spec).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import type { Browser } from "@playwright/test";
import { chromium } from "@playwright/test";

import {
	classifyOutcome,
	cumulativeLayoutShift,
	HYDRATION_RE,
	hasOverflow,
	measureOverflow,
	SERVER_RENDER_RE,
} from "./checks";

describe("console classifiers", () => {
	test("React #419 / #441 are server-render failures, not hydration", () => {
		for (const text of [
			"Error: Minified React error #419; visit https://react.dev/errors/419",
			"Uncaught Error: Minified React error #441; visit https://react.dev/errors/441",
			"Switched to client rendering because the server rendering errored",
		]) {
			expect(SERVER_RENDER_RE.test(text)).toBe(true);
		}
		expect(SERVER_RENDER_RE.test("Minified React error #4190")).toBe(false);
		expect(SERVER_RENDER_RE.test("Minified React error #418")).toBe(false);
		expect(HYDRATION_RE.test("Minified React error #418")).toBe(true);
	});
});

describe("classifyOutcome", () => {
	const base = {
		errorBoundary: false,
		finalPath: "/forum",
		notFoundUi: false,
		pattern: "/forum",
		status: 200,
	};

	test("a 200 page is ok", () => {
		expect(classifyOutcome(base)).toEqual({
			outcome: "ok",
			softNotFound: false,
		});
	});

	test("an error boundary streamed with 200 is an error", () => {
		expect(classifyOutcome({ ...base, errorBoundary: true }).outcome).toBe(
			"error"
		);
	});

	test("5xx is an error", () => {
		expect(classifyOutcome({ ...base, status: 503 }).outcome).toBe("error");
	});

	test("a not-found screen with 200 is a soft 404", () => {
		expect(classifyOutcome({ ...base, notFoundUi: true })).toEqual({
			outcome: "not-found",
			softNotFound: true,
		});
		expect(classifyOutcome({ ...base, notFoundUi: true, status: 404 })).toEqual(
			{ outcome: "not-found", softNotFound: false }
		);
	});

	test("redirect to /login and 403", () => {
		expect(classifyOutcome({ ...base, finalPath: "/login" }).outcome).toBe(
			"login"
		);
		expect(classifyOutcome({ ...base, status: 403 }).outcome).toBe("forbidden");
	});
});

// Real Chromium with the crawl's 390 px emulation (isMobile grows
// window.innerWidth to the content, which hid every overflow before).
const executablePath =
	process.env.E2E_CHROMIUM ??
	(existsSync("/opt/pw-browsers/chromium")
		? "/opt/pw-browsers/chromium"
		: chromium.executablePath());

describe.skipIf(!existsSync(executablePath))(
	"measureOverflow under isMobile emulation",
	() => {
		let browser: Browser;
		beforeAll(async () => {
			browser = await chromium.launch({ executablePath });
		});
		afterAll(async () => {
			await browser?.close();
		});

		async function measure(html: string, width?: number) {
			const context = await browser.newContext({
				hasTouch: true,
				isMobile: true,
				viewport: { height: 844, width: 390 },
			});
			const page = await context.newPage();
			await page.setContent(
				`<meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0">${html}</body>`
			);
			const report = await page.evaluate(measureOverflow, width);
			await context.close();
			return report;
		}

		test("detects a 520 px child at 390 px", async () => {
			const report = await measure(
				'<div id="wide" style="width:520px;height:10px"></div>',
				390
			);
			expect(report.viewportWidth).toBe(390);
			expect(report.scrollWidth).toBe(520);
			expect(hasOverflow(report)).toBe(true);
			expect(report.offenders[0]?.selector).toBe("div#wide");
		}, 30_000);

		test("falls back to clientWidth when no width is passed", async () => {
			const report = await measure(
				'<div style="width:520px;height:10px"></div>'
			);
			expect(report.viewportWidth).toBe(390);
			expect(hasOverflow(report)).toBe(true);
		}, 30_000);

		test("a fitting page has no overflow", async () => {
			const report = await measure(
				'<div style="width:100%;height:10px"></div>',
				390
			);
			expect(hasOverflow(report)).toBe(false);
			expect(report.offenders).toEqual([]);
		}, 30_000);
	}
);

describe("cumulativeLayoutShift", () => {
	test("takes the largest session window and ignores input-driven shifts", () => {
		expect(
			cumulativeLayoutShift([
				{ hadRecentInput: false, startTime: 100, value: 0.05 },
				{ hadRecentInput: false, startTime: 600, value: 0.05 },
				// > 1 s gap: a new window
				{ hadRecentInput: false, startTime: 3000, value: 0.2 },
				{ hadRecentInput: true, startTime: 3100, value: 0.5 },
			])
		).toBe(0.2);
		expect(cumulativeLayoutShift([])).toBe(0);
	});

	test("a window closes after 5 s even with steady shifts", () => {
		const entries = Array.from({ length: 12 }, (_, i) => ({
			hadRecentInput: false,
			startTime: i * 900,
			value: 0.01,
		}));
		expect(cumulativeLayoutShift(entries)).toBe(0.06);
	});
});

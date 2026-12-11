// Pure classifiers shared by the crawl (and unit-tested in checks.test.ts).
// No @playwright/test import: `measureOverflow` is serialised into the page
// with `page.evaluate`, so it must stay self-contained.
import type { Outcome } from "./routes";

/** Hydration mismatches (dev text and the minified production codes). */
export const HYDRATION_RE =
	/hydrat|did not match|server rendered (?:html|text)|Minified React error #(?:418|423|425)/iu;

/**
 * Server-render failures React recovered from on the client: #419 (a Suspense
 * boundary errored during SSR and switched to client rendering) and #441.
 * The document is still a 200, so the status check alone misses them.
 */
export const SERVER_RENDER_RE =
	/Minified React error #(?:419|441)\b|switched to client rendering|server could not finish this Suspense boundary/iu;

/** `data-error-boundary` on the rendered error.tsx / global-error.tsx screen. */
export const ERROR_BOUNDARY_SELECTOR = "[data-error-boundary]";

export interface OutcomeInput {
	/** An error boundary (error.tsx / global-error.tsx) is on screen. */
	errorBoundary: boolean;
	/** Pathname after redirects. */
	finalPath: string;
	/** "This page could not be found"-style UI is visible. */
	notFoundUi: boolean;
	/** Route pattern being crawled. */
	pattern: string;
	/** Document status (0 = no response). */
	status: number;
}

export interface OutcomeResult {
	outcome: Outcome;
	/** A not-found screen served with a non-404 status (soft 404). */
	softNotFound: boolean;
}

/**
 * Decide what a visit ended in. A rendered error boundary is an `error` even
 * when the stream started with 200, and a not-found screen counts as
 * `not-found` but is flagged as a soft 404 unless the status really is 404.
 */
export function classifyOutcome(input: OutcomeInput): OutcomeResult {
	if (input.finalPath === "/login" && input.pattern !== "/login") {
		return { outcome: "login", softNotFound: false };
	}
	if (input.status >= 500 || input.errorBoundary) {
		return { outcome: "error", softNotFound: false };
	}
	if (input.status === 404 || input.notFoundUi) {
		return { outcome: "not-found", softNotFound: input.status !== 404 };
	}
	if (input.status === 403) {
		return { outcome: "forbidden", softNotFound: false };
	}
	return { outcome: "ok", softNotFound: false };
}

export interface OverflowReport {
	offenders: { right: number; selector: string }[];
	scrollWidth: number;
	viewportWidth: number;
}

/**
 * Horizontal overflow at the layout viewport width. Under `isMobile`
 * emulation Chromium grows `window.innerWidth` to the content width (a 520 px
 * child gives innerWidth 520), so compare with `clientWidth` (stays at the
 * device width) or the viewport width passed in. Runs in the page.
 */
export function measureOverflow(viewportWidth?: number): OverflowReport {
	const root = document.documentElement;
	const width = viewportWidth ?? root.clientWidth;
	const scroll = root.scrollWidth;
	const offenders: { right: number; selector: string }[] = [];
	if (scroll > width + 1) {
		for (const el of document.body.querySelectorAll("*")) {
			const rect = el.getBoundingClientRect();
			if (rect.right > width + 1 && rect.width > 0) {
				const id = el.id ? `#${el.id}` : "";
				const cls =
					typeof el.className === "string" && el.className
						? `.${el.className.trim().split(/\s+/u).slice(0, 3).join(".")}`
						: "";
				offenders.push({
					right: Math.round(rect.right),
					selector: `${el.tagName.toLowerCase()}${id}${cls}`,
				});
			}
		}
	}
	return {
		offenders: offenders.sort((a, b) => b.right - a.right).slice(0, 5),
		scrollWidth: scroll,
		viewportWidth: width,
	};
}

export const hasOverflow = (report: OverflowReport | null): boolean =>
	Boolean(report && report.scrollWidth > report.viewportWidth + 1);

/** "Good" CLS threshold (web.dev): the crawl and the webperf suite fail above it. */
export const CLS_BUDGET = 0.1;

export interface LayoutShiftEntry {
	hadRecentInput: boolean;
	startTime: number;
	value: number;
}

/**
 * Cumulative Layout Shift as the browser reports it: the largest session
 * window (shifts < 1 s apart, window ≤ 5 s), ignoring shifts right after
 * input. Pure so it can be unit-tested; the page records raw entries.
 */
export function cumulativeLayoutShift(entries: LayoutShiftEntry[]): number {
	let max = 0;
	let current = 0;
	let windowStart = Number.NEGATIVE_INFINITY;
	let last = Number.NEGATIVE_INFINITY;
	for (const entry of [...entries].sort((a, b) => a.startTime - b.startTime)) {
		if (entry.hadRecentInput) {
			continue;
		}
		if (entry.startTime - last > 1000 || entry.startTime - windowStart > 5000) {
			current = 0;
			windowStart = entry.startTime;
		}
		current += entry.value;
		last = entry.startTime;
		max = Math.max(max, current);
	}
	return Math.round(max * 1000) / 1000;
}

/**
 * Init script (serialised into the page): buffers every layout-shift entry
 * on `window.__layoutShifts` with the shifted nodes for triage.
 */
export function recordLayoutShifts() {
	const w = window as unknown as {
		__layoutShifts?: (LayoutShiftEntry & { sources: string[] })[];
	};
	w.__layoutShifts = [];
	try {
		new PerformanceObserver((list) => {
			for (const raw of list.getEntries()) {
				const entry = raw as PerformanceEntry & {
					hadRecentInput: boolean;
					sources?: { node?: Node | null }[];
					value: number;
				};
				w.__layoutShifts?.push({
					hadRecentInput: entry.hadRecentInput,
					sources: (entry.sources ?? []).slice(0, 3).map((s) => {
						const el = s.node as Element | null | undefined;
						return el?.tagName
							? `${el.tagName}${el.id ? `#${el.id}` : ""}.${String(el.className).split(" ").slice(0, 3).join(".")}`
							: "";
					}),
					startTime: entry.startTime,
					value: entry.value,
				});
			}
		}).observe({ buffered: true, type: "layout-shift" });
	} catch {
		// layout-shift not supported (non-Chromium)
	}
}

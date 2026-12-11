// Test fixtures: theme forcing, demo-CDN routing and a page monitor that
// records console errors, hydration warnings and failed requests.
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import type { Page, Request, Response } from "@playwright/test";
import { test as base } from "@playwright/test";

import { HYDRATION_RE, SERVER_RENDER_RE } from "./checks";
import { DEMO_CDN, WEB_DIR } from "./env";

export type Theme = "light" | "dark";

export interface ConsoleIssue {
	text: string;
	type: string;
	url?: string;
}

export interface RequestIssue {
	/** `requestfailed` reason. */
	failure?: string;
	method: string;
	resourceType: string;
	/** HTTP status, or 0 when the request failed (network/aborted). */
	status: number;
	url: string;
}

export interface PageMonitor {
	consoleErrors: ConsoleIssue[];
	hydration: ConsoleIssue[];
	requests: RequestIssue[];
	/** Clear everything recorded so far (e.g. after sign-in setup). */
	reset: () => void;
	/** React #419/#441: SSR failed and the client re-rendered (still a 200). */
	serverRender: ConsoleIssue[];
}

const PUBLIC_DIR = join(WEB_DIR, "public");
const TYPES: Record<string, string> = {
	".png": "image/png",
	".svg": "image/svg+xml",
};

/** Serve `https://cdn.example.com/hype-demo/<path>` from apps/web/public/demo. */
export async function routeDemoCdn(page: Page) {
	await page.route(`${DEMO_CDN}/**`, async (route) => {
		const path = new URL(route.request().url()).pathname.replace(
			"/hype-demo/",
			""
		);
		const file = normalize(join(PUBLIC_DIR, "demo", path));
		if (!file.startsWith(join(PUBLIC_DIR, "demo"))) {
			return route.fulfill({ status: 404 });
		}
		try {
			return await route.fulfill({
				body: await readFile(file),
				contentType: TYPES[extname(file)] ?? "application/octet-stream",
			});
		} catch {
			return route.fulfill({ status: 404 });
		}
	});
}

/** Force next-themes (localStorage `theme`) and the media query. */
export async function forceTheme(page: Page, theme: Theme) {
	await page.emulateMedia({ colorScheme: theme });
	await page.addInitScript((t) => {
		try {
			window.localStorage.setItem("theme", t);
		} catch {
			// storage disabled
		}
	}, theme);
}

export function monitorPage(page: Page): PageMonitor {
	const monitor: PageMonitor = {
		consoleErrors: [],
		hydration: [],
		requests: [],
		serverRender: [],
		reset() {
			monitor.serverRender.length = 0;
			monitor.consoleErrors.length = 0;
			monitor.hydration.length = 0;
			monitor.requests.length = 0;
		},
	};
	page.on("console", (msg) => {
		const text = msg.text();
		const entry = {
			text: text.slice(0, 2000),
			type: msg.type(),
			url: msg.location().url,
		};
		if (HYDRATION_RE.test(text)) {
			monitor.hydration.push(entry);
		}
		if (SERVER_RENDER_RE.test(text)) {
			monitor.serverRender.push(entry);
		}
		if (msg.type() === "error") {
			monitor.consoleErrors.push(entry);
		}
	});
	page.on("pageerror", (error) => {
		const entry = {
			text: `${error.name}: ${error.message}`.slice(0, 2000),
			type: "pageerror",
		};
		monitor.consoleErrors.push(entry);
		if (HYDRATION_RE.test(error.message)) {
			monitor.hydration.push(entry);
		}
		if (SERVER_RENDER_RE.test(error.message)) {
			monitor.serverRender.push(entry);
		}
	});
	page.on("requestfailed", (request: Request) => {
		const failure = request.failure()?.errorText ?? "failed";
		// Navigations/prefetches the page itself cancelled are not failures.
		if (/ERR_ABORTED|NS_BINDING_ABORTED/u.test(failure)) {
			return;
		}
		monitor.requests.push({
			failure,
			method: request.method(),
			resourceType: request.resourceType(),
			status: 0,
			url: request.url(),
		});
	});
	page.on("response", (response: Response) => {
		if (response.status() >= 400) {
			monitor.requests.push({
				method: response.request().method(),
				resourceType: response.request().resourceType(),
				status: response.status(),
				url: response.url(),
			});
		}
	});
	return monitor;
}

export const test = base.extend<{ monitor: PageMonitor }>({
	monitor: async ({ page }, use) => {
		await routeDemoCdn(page);
		await use(monitorPage(page));
	},
});

export { expect } from "@playwright/test";

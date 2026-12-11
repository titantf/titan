// Reaching and reading a screen of the app, and the runtime errors it raised.
import type { Locator, Page } from "@playwright/test";
import { expect } from "@playwright/test";

import { API } from "./session";

interface Problems {
	api: string[];
	console: string[];
	page: string[];
}

/** Collect runtime errors and failed API calls for the current screen. */
export function watch(page: Page) {
	const problems: Problems = { api: [], console: [], page: [] };
	page.on("pageerror", (e) => problems.page.push(e.message.slice(0, 300)));
	page.on("console", (m) => {
		if (m.type() === "error") {
			problems.console.push(m.text().slice(0, 300));
		}
	});
	page.on("response", (r) => {
		if (r.url().startsWith(API) && r.status() >= 400) {
			problems.api.push(`${r.status()} ${r.request().method()} ${r.url()}`);
		}
	});
	return { problems };
}

/**
 * Console noise that is not an app bug: item art and avatars live on the site
 * origin, which the probe does not serve; heroui-native's colorKit cannot
 * parse the web theme's computed hover colour of a secondary Button (it
 * falls back to black for the press highlight; web only, cosmetic).
 */
const IGNORED_CONSOLE = [
	/Failed to load resource/u,
	/^\[colorKit\.RGB\] An error occurred while attempting to convert/u,
];

export function expectClean(problems: Problems, screen: string) {
	expect.soft(problems.page, `${screen}: uncaught errors`).toEqual([]);
	expect
		.soft(
			problems.console.filter((c) => !IGNORED_CONSOLE.some((re) => re.test(c))),
			`${screen}: console errors`
		)
		.toEqual([]);
	expect.soft(problems.api, `${screen}: failed API calls`).toEqual([]);
}

/** First *visible* match: screens below the top of a stack stay mounted (hidden). */
export const seen = (page: Page, text: RegExp | string) =>
	page.getByText(text).filter({ visible: true }).first();

export async function visit(page: Page, path: string) {
	await page.goto(path);
	await page.waitForLoadState("networkidle").catch(() => undefined);
}

/** Opens `path`, waits for `text` and checks the screen raised no errors. */
export async function expectRenders(
	page: Page,
	path: string,
	text: RegExp | string
) {
	const w = watch(page);
	await visit(page, path);
	await expect(seen(page, text)).toBeVisible();
	expectClean(w.problems, path);
}

/** Opens the seeded "Weekly Community MvM" event from the events list. */
export async function openEvent(page: Page) {
	await visit(page, "/events");
	await seen(page, /Weekly Community MvM/u).click();
}

/** Opens a server's detail screen and returns its visible Favourite switch. */
export async function openFavouriteToggle(
	page: Page,
	host: RegExp
): Promise<Locator> {
	await visit(page, "/servers");
	await seen(page, host).click();
	const toggle = page.getByRole("switch", { name: "Favourite" });
	await expect(toggle).toBeVisible();
	return toggle;
}

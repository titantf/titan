// A lost answer: a request the real API did, and whose answer the page never
// gets. With the walk that every form takes, on a desktop and on a phone.
import {
	expect,
	type Locator,
	type Page,
	type Route,
	test,
} from "@playwright/test";

import type { SessionRole } from "../env";
import type { Api } from "../flows/helpers";
import { centre } from "./forum-kit";
import { onlyLocal, openScreen, type Screen, WIDTHS, type Width } from "./kit";

export const UNKNOWN = "We could not confirm whether this went through.";

export const noAnswer = (route: Route) =>
	route.fulfill({
		json: { error: { code: "OUTCOME_UNKNOWN", message: UNKNOWN } },
		status: 503,
	});

/** The next request to exactly this path is done, but its answer is lost. */
export async function loseNextAnswer(
	page: Page,
	path: string,
	method: "DELETE" | "PATCH" | "POST" | "PUT" = "POST"
): Promise<void> {
	let lost = false;
	await page.route(
		(url) => url.pathname === path,
		async (route) => {
			if (lost || route.request().method() !== method) {
				await route.fallback();
				return;
			}
			lost = true;
			const done = await route.fetch();
			expect(done.ok(), `${path}: ${done.status()}`).toBe(true);
			await noAnswer(route);
		}
	);
}

/** How many rows of a list of one's own hold these words. */
export async function countMine(
	api: Api,
	path: string,
	words: string
): Promise<number> {
	const res = await api.get<{ items: unknown[] }>(path);
	expect(res.status).toBe(200);
	return res.body.items.filter((row) => JSON.stringify(row).includes(words))
		.length;
}

export const shootAt = async ({ shoot }: Screen, on: Locator, name: string) => {
	await centre(on);
	await shoot(name);
};

/** One walk per width, each with its own player's screen. */
export function walk(
	title: string,
	role: SessionRole,
	go: (screen: Screen, width: Width) => Promise<void>
) {
	for (const width of WIDTHS) {
		test(`${title} (${width})`, async ({ browser }) => {
			test.setTimeout(240_000);
			onlyLocal();
			const screen = await openScreen(browser, role, width);
			// "Leave site?", which some forms ask: yes.
			screen.page.on("dialog", (dialog) => dialog.accept());
			await go(screen, width);
			await screen.context.close();
		});
	}
}

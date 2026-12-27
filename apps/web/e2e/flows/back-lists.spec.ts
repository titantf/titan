// Back to an endless list has the same rows and the same spot, also after the
// query cache let its pages go (five minutes away), and a fresh visit of the
// list does not take over the spot of an earlier one. The unit tests next to
// use-list-restore.ts have the rest.
import { expect, type Page, test } from "@playwright/test";

import { ROLE_USERS } from "../env";
import { quietNetwork } from "../quiet-network";
import { inDatabase } from "../two-step/kit";
import { openSession } from "./helpers";

const SETTLE_MS = 2000;
/** A year without updates of its own in the demo. */
const YEAR = 2011;
const LIST = `/updates?year=${YEAR}`;
/** Three pages of 24. */
const ROWS = 72;
const NOTE = "back-lists walk";
const ROW_LINKS = 'main a[href^="/updates/back-lists-"]';
/** Longer than the query cache keeps a list nobody looks at. */
const LONG_AWAY = "06:00";
/** How far off the old spot may be: a row above can be a line taller. */
const NEAR_PX = 80;

const SEED = `
	await db.UpdateEntryModel.deleteMany({ summary: process.env.NOTE });
	const first = Date.UTC(Number(process.env.YEAR), 0, 2);
	await db.UpdateEntryModel.create(
		Array.from({ length: Number(process.env.ROWS) }, (_, i) => ({
			body: { text: process.env.NOTE },
			date: new Date(first + i * 86_400_000),
			movedAt: new Date(),
			slug: "back-lists-" + i,
			source: {
				id: "back-lists-" + i,
				kind: "titan",
				url: "https://example.com/back-lists-" + i,
			},
			summary: process.env.NOTE,
			title: "Back walk " + i,
			type: "patch",
		}))
	);
`;
const CLEAN = `
	await db.UpdateEntryModel.deleteMany({ summary: process.env.NOTE });
`;
const EXTRA = {
	KEY: ROLE_USERS.user,
	NOTE,
	ROWS: String(ROWS),
	YEAR: String(YEAR),
};

test.describe.configure({ mode: "serial" });
test.beforeAll(() => {
	inDatabase("add old updates", SEED, EXTRA);
});
test.afterAll(() => {
	inDatabase("take the old updates away", CLEAN, EXTRA);
});

const spot = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

/** Goes there as a link does: the site stays, only the page is new. */
async function goTo(page: Page, path: string) {
	await page.evaluate((to) => {
		const { next } = window as unknown as {
			next: { router: { push: (href: string) => void } };
		};
		next.router.push(to);
	}, path);
	await page.waitForURL((url) => url.pathname === path.split("?")[0]);
	await quietNetwork(page, SETTLE_MS);
}

/** Scrolls until every row is there, then a little up from the end. */
async function readToTheEnd(page: Page): Promise<number> {
	const rows = page.locator(ROW_LINKS);
	await expect(async () => {
		await page.evaluate(() =>
			window.scrollTo(0, document.documentElement.scrollHeight)
		);
		await expect(rows.last()).toHaveAttribute("href", /back-lists-0$/u, {
			timeout: 1000,
		});
	}).toPass({ timeout: 30_000 });
	await page.evaluate(() => window.scrollBy(0, -900));
	// The spot is kept with the next frame.
	await page.waitForTimeout(500);
	return spot(page);
}

test("Back after a long time has the same rows and the same spot", async ({
	browser,
}) => {
	test.setTimeout(120_000);
	const { context, page } = await openSession(browser, "user");
	await page.clock.install();
	await page.goto(LIST);
	await quietNetwork(page, SETTLE_MS);
	const left = await readToTheEnd(page);
	expect(left).toBeGreaterThan(1000);

	await goTo(page, "/chat");
	await page.clock.fastForward(LONG_AWAY);
	await page.goBack();

	await expect(page.locator(ROW_LINKS).last()).toHaveAttribute(
		"href",
		/back-lists-0$/u,
		{ timeout: 20_000 }
	);
	await expect
		.poll(async () => Math.abs((await spot(page)) - left))
		.toBeLessThan(NEAR_PX);
	await context.close();
});

test("Back to a fresh visit is at the top, where it was left", async ({
	browser,
}) => {
	test.setTimeout(120_000);
	const { context, page } = await openSession(browser, "user");
	await page.goto(LIST);
	await quietNetwork(page, SETTLE_MS);
	expect(await readToTheEnd(page)).toBeGreaterThan(1000);

	await goTo(page, "/chat");
	await goTo(page, LIST);
	expect(await spot(page)).toBe(0);
	await goTo(page, "/chat");
	await page.goBack();
	await page.waitForURL((url) => url.pathname === "/updates");
	await quietNetwork(page, SETTLE_MS);
	expect(await spot(page)).toBe(0);
	await context.close();
});

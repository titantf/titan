// A long list of finished runs draws the ones further down once they come near
// the screen (#1459). They are still found by Tab, their names get their right
// width then, and nothing the reader looks at moves. The runs are made up and
// come to the browser as the API's answer, on a profile's own runs page.
import { expect, type Page, test } from "@playwright/test";

import { me, openSession } from "./helpers";

const SHOTS = process.env.E2E_PROOF_SHOTS === "1";
const RUNS = 20;
/** Drawn with the page (FIRST_RUNS in mission-run-list.tsx). */
const FIRST = 5;
const TAG = "is away";
/** Room for a name alone: the tag wraps out of sight. */
const ROOM = 80;
const SIZES = [
	{ height: 900, width: 1440 },
	{ height: 844, width: 390 },
] as const;
const STEP_PX = 700;
/** More than the links of one run: its title and four players. */
const MOST_TABS = 12;
const LOADED = { timeout: 25_000 };

const player = (n: number) => {
	const steamId = `7656119800${String(n).padStart(7, "0")}`;
	return {
		classes: ["soldier", "medic"],
		player: {
			avatar: "",
			name: `Runner ${n}`,
			nameColor: "",
			steamId,
			tags: { back: { color: "ffffff", text: TAG }, front: null },
		},
		steamId,
	};
};

const ITEMS = Array.from({ length: RUNS }, (_, i) => ({
	completedAt: new Date(Date.UTC(2026, 11, 20) - i * 3_600_000).toISOString(),
	id: String(i).padStart(24, "a"),
	mission: {
		id: "mvm_decoy_advanced2",
		map: "mvm_decoy",
		name: `Run ${i}`,
		tier: "advanced",
	},
	mode: "normal",
	players: [1, 2, 3, 4].map((n) => player(i * 4 + n)),
	seconds: 1200 + i,
	stars: 3,
	status: "ranked",
	teamSize: 4,
	waves: 7,
}));

const rows = (page: Page) =>
	page.locator('main li:has(> div h2 a[href*="/leaderboards/missions/run/"])');

/** The rows whose content the browser has laid out, by their place. */
const drawn = (page: Page) =>
	rows(page).evaluateAll((all) =>
		all.flatMap((row, i) => {
			const title = row.querySelector("h2");
			return title?.checkVisibility({ contentVisibilityAuto: true }) ? [i] : [];
		})
	);

/** How far each name's box in this row ends from what it shows, px. */
const emptyEnds = (page: Page, row: number) =>
	rows(page)
		.nth(row)
		.locator("[data-name-text]")
		.evaluateAll((names) =>
			names.map((name) => {
				const box = name.parentElement?.parentElement;
				const end = box?.getBoundingClientRect().right ?? 0;
				return Math.abs(end - name.getBoundingClientRect().right);
			})
		);

/** Where the row in the middle of the screen is, and which one it is. */
const middleRow = (page: Page) =>
	rows(page).evaluateAll((all) => {
		const middle = window.innerHeight / 2;
		const at = all.findIndex(
			(row) => row.getBoundingClientRect().bottom > middle
		);
		return { at, top: all[at]?.getBoundingClientRect().top ?? 0 };
	});

for (const size of SIZES) {
	test(`runs further down are drawn near the screen (${size.width}) (#1459)`, async ({
		browser,
	}, info) => {
		const { api, page } = await openSession(browser, "user");
		const { profile } = await me(api);
		await page.setViewportSize(size);
		await page.route("**/api/social/profiles/*/missions/runs?**", (route) =>
			route.fulfill({
				json: {
					items: ITEMS,
					maps: ["mvm_decoy"],
					page: 1,
					pages: 1,
					servers: [],
					total: RUNS,
				},
			})
		);
		await page.goto(`/u/${profile.steamId}/runs`);
		await expect(rows(page)).toHaveCount(RUNS, LOADED);
		await page.addStyleTag({
			content: `main li .truncate:has(> * [data-name-text]) { max-width: ${ROOM}px }`,
		});
		await page.evaluate(() => document.fonts.ready);

		await test.step("the last ones wait", async () => {
			await expect(page.locator("main li[data-late-row]")).toHaveCount(
				RUNS - FIRST
			);
			expect(await drawn(page)).not.toContain(RUNS - 1);
		});

		await test.step("Tab goes on into a row that waited", async () => {
			const next = rows(page).nth(FIRST).locator("h2 a");
			await rows(page)
				.nth(FIRST - 1)
				.locator("h2 a")
				.focus();
			// Counted, not timed: a busy machine takes seconds for one Tab.
			const isThere = () =>
				next.evaluate((link) => link === document.activeElement);
			for (let tabs = 0; tabs < MOST_TABS && !(await isThere()); tabs += 1) {
				await page.keyboard.press("Tab");
			}
			await expect(next).toBeFocused();
			await expect(next).toBeInViewport();
		});

		await test.step("nothing in sight moves on the way down", async () => {
			let last = -1;
			while (last < RUNS - 1) {
				await page.evaluate(
					(by) => window.scrollBy({ behavior: "instant", top: by }),
					STEP_PX
				);
				await page.waitForTimeout(100);
				const before = await middleRow(page);
				await page.waitForTimeout(400);
				const after = await middleRow(page);
				expect(after.at).toBe(before.at);
				expect(Math.abs(after.top - before.top)).toBeLessThanOrEqual(1);
				const seen = await drawn(page);
				expect(Math.max(...seen)).toBeGreaterThanOrEqual(last);
				last = Math.max(...seen);
			}
		});

		await test.step("the last names end where they should", async () => {
			await rows(page)
				.nth(RUNS - 1)
				.scrollIntoViewIfNeeded();
			await expect
				.poll(async () => Math.max(...(await emptyEnds(page, RUNS - 1))))
				.toBeLessThanOrEqual(2);
			if (SHOTS) {
				await info.attach(`late-runs-${size.width}.png`, {
					body: await page.screenshot(),
					contentType: "image/png",
				});
			}
		});
	});
}

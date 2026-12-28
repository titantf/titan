// The one page of MvM missions (#4160) and the MvM Book of a profile (#4074):
// signed in and signed out, on a phone, an iPad and a desktop, light and dark.
import { expect, type Locator, type Page, test } from "@playwright/test";

import { collectionPageHref } from "../../src/config/collection-views";
import { ROLE_USERS } from "../env";
import { me } from "../flows/helpers";
import { DESKTOP, PHONE, shoot } from "../new-marks/kit";
import { inDatabase } from "../two-step/kit";
import { enter } from "./kit";

const TABLET = { height: 1180, width: 820 };
const SIZES = [PHONE, TABLET, DESKTOP];
const SLOW = { timeout: 30_000 };
const PATH = "/missions";

/** Ranked runs, as the recorder saves them: solo, in a team, x1000. */
const SAVE_RUNS = `
	const runs = [
		{ map: "mvm_coaltown", stars: 5, time: 512.345, exact: true },
		{ map: "mvm_coaltown", popfile: "mvm_coaltown_advanced", stars: 3, time: 1312 },
		{ map: "mvm_decoy", stars: 2, time: 2400, teamSize: 6 },
		{ map: "mvm_decoy", popfile: "mvm_decoy_advanced", stars: 1, time: 3821 },
		{ map: "mvm_bigrock", stars: 4, time: 95, x1000: true },
		{ map: "mvm_mannworks", stars: 0, time: 4100, teamSize: 2 },
	];
	await db.NovusMissionCompletionModel.collection.insertMany(
		runs.map((run, n) => ({
			completedAt: new Date(Date.now() - (n + 1) * 3_600_000),
			popfile: "",
			sessionId: new db.mongoose.Types.ObjectId(),
			steamId: user.steamId,
			teamSize: 1,
			unranked: "",
			waves: 6,
			x1000: false,
			...run,
		}))
	);
`;

const picture = (page: Page, name: string, at?: Locator) =>
	shoot(page, `missions-${name}`, SIZES, { at, suite: "design-proof" });

/** Nothing on the page is wider than the screen. */
async function expectFits(page: Page) {
	for (const size of SIZES) {
		await page.setViewportSize(size);
		const extra = await page.evaluate(
			() =>
				document.documentElement.scrollWidth -
				document.documentElement.clientWidth
		);
		expect(extra, `wider than ${size.width}`).toBeLessThanOrEqual(0);
	}
}

async function open(page: Page, address: string) {
	await page.goto(address);
	await expect(page.getByLabel("Search missions").first()).toBeVisible(SLOW);
}

/** A second choice before the page of the first is here keeps both (#4338). */
async function twoQuickChoices(page: Page) {
	const slowPages = /[?&]_rsc=/;
	await page.setViewportSize(DESKTOP);
	await open(page, PATH);
	await page.route(slowPages, async (route) => {
		await new Promise((done) => setTimeout(done, 1500));
		await route.continue();
	});
	await page.getByRole("button", { name: "One list" }).first().click();
	await page.getByRole("button", { name: "Played now" }).first().click();
	await expect(page).toHaveURL(/[?&]live=1/, SLOW);
	await expect(page).toHaveURL(/[?&]group=none/);
	await page.unroute(slowPages);
}

test("the missions, their filters and a player's book", async ({ browser }) => {
	test.setTimeout(420_000);
	const { api, page } = await enter(browser, "user");
	inDatabase("save MvM runs", SAVE_RUNS, { KEY: ROLE_USERS.user });
	const { steamId } = (await me(api)).profile;

	await open(page, PATH);
	await expect(page.locator("main h1").first()).toHaveText("MvM missions");
	await picture(page, "top");
	const card = page.locator("main section li").first();
	await picture(page, "cards", card);
	await expectFits(page);

	await open(page, `${PATH}?group=none&records=with&sort=time`);
	await picture(page, "one-list", page.locator("main section li").first());
	await expectFits(page);

	await open(page, `${PATH}?map=mvm_coaltown`);
	await picture(page, "one-map");

	await open(page, `${PATH}?q=nothing-like-this`);
	await expect(page.getByText("No mission matches")).toBeVisible(SLOW);
	await picture(page, "no-match", page.getByText("No mission matches"));

	// On a phone the choices are in a drawer from the bottom.
	await page.setViewportSize(PHONE);
	await open(page, PATH);
	await page
		.getByRole("button", { name: /filters/i })
		.first()
		.click();
	await expect(page.getByRole("dialog")).toBeVisible(SLOW);
	await shoot(page, "missions-drawer", [PHONE], { suite: "design-proof" });
	await page.setViewportSize(DESKTOP);

	await open(page, collectionPageHref("mvm", steamId));
	await picture(page, "book");
	await picture(page, "book-cards", page.locator("main section li").first());
	await expectFits(page);

	await twoQuickChoices(page);

	const guest = await browser.newContext({ viewport: DESKTOP });
	const visitor = await guest.newPage();
	await open(visitor, PATH);
	await picture(visitor, "guest");
	await guest.close();
});

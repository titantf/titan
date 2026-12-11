// Every tab and stack screen renders seeded data without runtime errors.
import { expect, test } from "@playwright/test";

import {
	expectClean,
	expectRenders,
	seen,
	visit,
	watch,
} from "../support/screen";

/** The tabs a signed-out visitor sees. */
export function signedOutTabs() {
	for (const [path, text] of [
		["/", /titan\.tf/u],
		["/servers", /sg1\.demo\.titan\.tf/u],
		["/market", /lowest price per item/iu],
		["/forum", /Server crash during boss wave|What do you think/u],
		["/me", /Sign in with Steam/u],
	] as const) {
		test(`tab ${path} renders`, async ({ page }) => {
			await expectRenders(page, path, text);
		});
	}
}

/** Every tab and stack screen of a signed-in player, with its seeded data. */
export function signedInScreens() {
	const screens: [string, RegExp][] = [
		["/", /Daily rewards & quests/u],
		["/servers", /sg1\.demo\.titan\.tf/u],
		["/market", /lowest price per item/iu],
		["/forum", /What do you think|Server crash during boss wave/u],
		["/me", /Pyrolysis/u],
		["/trades", /Incoming/u],
		["/inventory", /Fire Trail/u],
		["/events", /Weekly Community MvM/u],
		["/giveaways", /Weekend trail drop/u],
		["/lottery", /Tickets sold/u],
		["/leaderboards", /Bonk Boy/u],
		["/notifications", /Mark all read/u],
		["/progress", /^daily rewards$/iu],
		["/market/mine", /Sell an item/u],
		["/market/sell", /Pick the item you want to sell/u],
		["/settings/notifications", /Quiet hours/iu],
		// The bundle's third-party notices (assets/third-party-notices.json).
		["/settings/licenses", /react-native \d/u],
	];
	for (const [path, text] of screens) {
		test(`screen ${path} renders seeded data`, async ({ page }) => {
			await expectRenders(page, path, text);
		});
	}
}

/** Detail screens, reached by tapping the first row of their list. */
export function detailScreens() {
	const details: [string, RegExp, RegExp, RegExp][] = [
		[
			"/forum",
			/Server crash during boss wave/u,
			/\/forum\/\w+/u,
			/Reply|comment/iu,
		],
		["/servers", /sg1\.demo\.titan\.tf/u, /\/servers\/\w+/u, /Favourite/u],
		["/events", /Weekly Community MvM/u, /\/events\/\w+/u, /Your RSVP/iu],
		["/giveaways", /Weekend trail drop/u, /\/giveaways\/\w+/u, /entries/iu],
		["/trades", /#[0-9A-F]+\b/iu, /\/trades\/\w+/u, /You give/iu],
		["/inventory", /Fire Trail/u, /\/inventory\/\w+/u, /Fire Trail/u],
		[
			"/market",
			/Skull Charm/u,
			/\/market\/item\/\w+/u,
			/Skull Charm|listing/iu,
		],
	];
	for (const [list, row, url, text] of details) {
		test(`detail from ${list} renders`, async ({ page }) => {
			const w = watch(page);
			await visit(page, list);
			await seen(page, row).click();
			await expect(page).toHaveURL(url);
			await page.waitForLoadState("networkidle").catch(() => undefined);
			await expect(seen(page, text)).toBeVisible();
			expectClean(w.problems, `${list} → detail`);
		});
	}
}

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
		["/", /titan\.tf/],
		["/servers", /sg1\.demo\.titan\.tf/],
		["/market", /lowest price per item/i],
		["/forum", /Server crash during boss wave|What do you think/],
		["/me", /Sign in with Steam/],
	] as const) {
		test(`tab ${path} renders`, async ({ page }) => {
			await expectRenders(page, path, text);
		});
	}
}

/** Every tab and stack screen of a signed-in player, with its seeded data. */
export function signedInScreens() {
	const screens: [string, RegExp][] = [
		["/", /Daily rewards & quests/],
		["/servers", /sg1\.demo\.titan\.tf/],
		["/market", /lowest price per item/i],
		["/forum", /What do you think|Server crash during boss wave/],
		["/me", /Pyrolysis/],
		["/trades", /Incoming/],
		["/inventory", /Fire Trail/],
		["/events", /Weekly Community MvM/],
		["/giveaways", /Weekend trail drop/],
		["/lottery", /Tickets sold/],
		["/leaderboards", /Bonk Boy/],
		["/notifications", /Mark all read/],
		["/progress", /^daily rewards$/i],
		["/market/mine", /Sell an item/],
		["/market/sell", /Pick the item you want to sell/],
		["/settings/notifications", /Quiet hours/i],
		// The bundle's third-party notices (assets/third-party-notices.json).
		["/settings/licenses", /react-native \d/],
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
			/Server crash during boss wave/,
			/\/forum\/\w+/,
			/Reply|comment/i,
		],
		["/servers", /sg1\.demo\.titan\.tf/, /\/servers\/\w+/, /Favourite/],
		["/events", /Weekly Community MvM/, /\/events\/\w+/, /Your RSVP/i],
		["/giveaways", /Weekend trail drop/, /\/giveaways\/\w+/, /entries/i],
		["/trades", /#[0-9A-F]+\b/i, /\/trades\/\w+/, /You give/i],
		["/inventory", /Fire Trail/, /\/inventory\/\w+/, /Fire Trail/],
		["/market", /Skull Charm/, /\/market\/item\/\w+/, /Skull Charm|listing/i],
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

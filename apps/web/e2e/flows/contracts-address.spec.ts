// The address of the Contracts board (#1459): a bare /contracts shows its tab,
// a search writes itself there, and neither asks the server for the page a
// second time. After another tab, Back shows the search as it was left. As a
// visitor: a player's view is saved, and the other board tests share it.
import { expect, type Request, test } from "@playwright/test";

import { BASE_URL } from "../env";
import { routeDemoCdn } from "../fixtures";
import { quietNetwork, watchNetwork } from "../quiet-network";

const SETTLE_MS = 2000;
const MARKET = "/contracts/market";
/** Another tab brings its own 3D merchant, slow without a graphics card. */
const TAB_CHANGE = { timeout: 20_000 };

/** The Market page itself, not the small part of it a link loads early. */
const isMarketPage = (request: Request): boolean => {
	const headers = request.headers();
	return (
		new URL(request.url()).pathname === MARKET &&
		headers.rsc !== undefined &&
		headers["next-router-prefetch"] === undefined &&
		headers["next-router-segment-prefetch"] === undefined
	);
};

test("the board writes its address without loading twice (#1459)", async ({
	browser,
}) => {
	test.setTimeout(120_000);
	const context = await browser.newContext({ baseURL: BASE_URL });
	const page = await context.newPage();
	await routeDemoCdn(page);
	watchNetwork(page);
	const again: string[] = [];
	page.on("request", (request) => {
		if (isMarketPage(request)) {
			again.push(request.url());
		}
	});
	const url = (search: string) => (at: URL) =>
		at.pathname === MARKET && at.search === search;
	const toSide = async () => {
		await page
			.getByRole("navigation", { name: "Contract types" })
			.getByRole("link", { name: "Side Hustle" })
			.click();
		await expect(page).toHaveURL("/contracts/side", TAB_CHANGE);
	};

	await page.goto("/contracts");
	await expect(page).toHaveURL(url(""));
	await quietNetwork(page, SETTLE_MS);
	expect(again).toEqual([]);

	const box = page.getByRole("searchbox", { name: "Search contracts" });
	await box.fill("medic");
	await expect(page).toHaveURL(url("?q=medic"));
	await quietNetwork(page, SETTLE_MS);
	await expect(box).toBeFocused();
	expect(again).toEqual([]);

	await toSide();
	await page.goBack();
	await expect(page).toHaveURL(url("?q=medic"), TAB_CHANGE);
	await expect(box).toHaveValue("medic", TAB_CHANGE);

	await box.fill("");
	await expect(page).toHaveURL(url(""));
	await toSide();
	await page.goBack();
	await expect(page).toHaveURL(url(""), TAB_CHANGE);
	await expect(box).toHaveValue("", TAB_CHANGE);
	await context.close();
});

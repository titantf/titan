// The sidebar's "new" counters (#1559), as on titan.tf: a number for what is
// new, "!" for something to claim, against the browser mock (`?mock=news`).
import { expect, test } from "@playwright/test";

import { open, seriousViolations, watch } from "./helpers";

const MARKET = /^Market\s*, 3 new items$/u;
const SUPPLY = /^Supply Store\s*, 120 new items$/u;
const COMMUNITY = /^Community\s*, something to claim$/u;
const EVENTS = /^Events\s*, something to claim$/u;

test("rows count what is new on titan.tf", async ({ page }) => {
	const problems = watch(page);
	await open(page, "home", ["no-auto-update", "news"]);
	const nav = page.getByRole("navigation", { name: "Pages" });
	// Trades and the Outpost have no row of their own here.
	const market = nav.getByRole("button", { name: MARKET });
	await expect(market.locator(".badge-pop")).toHaveText("3");
	const supply = nav.getByRole("button", { name: SUPPLY });
	await expect(supply.locator(".badge-pop")).toHaveText("99+");
	// Shut, Community still says what waits on a page under it.
	const community = nav.getByRole("button", { name: COMMUNITY });
	await expect(community.locator(".badge-pop")).toHaveText("!");
	await nav.getByRole("button", { name: "Community pages" }).click();
	await expect(nav.getByRole("button", { name: EVENTS })).toBeVisible();
	await expect(nav.locator(".badge-pop")).toHaveCount(3);
	expect(await seriousViolations(page)).toEqual([]);
	expect(problems).toEqual([]);
});

test("nothing new, no counters", async ({ page }) => {
	await open(page, "home", ["no-auto-update"]);
	const nav = page.getByRole("navigation", { name: "Pages" });
	await expect(
		nav.getByRole("button", { exact: true, name: "Market" })
	).toBeVisible();
	await expect(nav.locator(".badge-pop")).toHaveCount(0);
});

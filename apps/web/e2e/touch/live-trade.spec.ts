// A live trade between two players on an iPad (#3571): the X that says a tap
// takes an item off shows on the viewer's own items without a hover, in the
// light theme at 820 wide. With a mouse it waits for the hover.
import { expect, type Page, test } from "@playwright/test";

import { forceTheme } from "../fixtures";
import { openSession, type Session } from "../flows/helpers";
import { givePets } from "./kit";

const IPAD = { height: 1180, width: 820 };
const TABLES = "/api/market/live-trades";
const TAKE_OFF = /^Take .+ off the table$/;

const ownTiles = (page: Page) => page.getByRole("button", { name: TAKE_OFF });
const isCoarse = (page: Page) =>
	page.evaluate(() => matchMedia("(pointer: coarse)").matches);

/** Puts one tradable item of this player on the table. */
async function putDown({ api }: Session, table: string) {
	const { body } = await api.get<{
		items: { inventoryItemId: string; tradable: boolean }[];
	}>(`${TABLES}/inventory`);
	const item = body.items.find((entry) => entry.tradable);
	expect(item, "an item that can be traded").toBeDefined();
	const put = await api.send("POST", `${TABLES}/${table}/actions`, {
		itemId: item?.inventoryItemId,
		type: "add_item",
	});
	expect(put.status, JSON.stringify(put.body)).toBe(200);
}

test.beforeAll(givePets);

test("a finger sees what takes an item off the live table", async ({
	browser,
}, testInfo) => {
	const finger = await openSession(browser, "user2", { touch: true });
	const mouse = await openSession(browser, "user");
	for (const { page } of [finger, mouse]) {
		await forceTheme(page, "light");
		await page.setViewportSize(IPAD);
		// Only a player with an open page can be invited.
		await page.goto("/trading/live");
	}

	const url = await finger.api.get<{ partner: string; secret: string }>(
		"/api/market/trades/url"
	);
	let table = "";
	await expect(async () => {
		const invite = await mouse.api.send<{ id: string }>("POST", TABLES, {
			player: `https://titan.tf/trading/new?${new URLSearchParams(url.body)}`,
		});
		expect(invite.status, JSON.stringify(invite.body)).toBe(201);
		table = invite.body.id;
	}).toPass({ intervals: [3000], timeout: 30_000 });
	const sat = await finger.api.send("POST", `${TABLES}/${table}/actions`, {
		type: "accept",
	});
	expect(sat.status, JSON.stringify(sat.body)).toBe(200);
	await putDown(finger, table);
	await putDown(mouse, table);

	for (const { page } of [finger, mouse]) {
		await page.goto(`/trading/live/${table}`);
		// One of the two items is the viewer's own; only that one is a button.
		await expect(ownTiles(page)).toHaveCount(1);
	}
	expect(await isCoarse(finger.page)).toBe(true);
	expect(await isCoarse(mouse.page)).toBe(false);
	const cross = (page: Page) => ownTiles(page).locator("svg.lucide-x");
	await expect(cross(finger.page)).toBeVisible();
	const box = await cross(finger.page).boundingBox();
	expect(box?.width).toBeGreaterThanOrEqual(12);
	await expect(cross(mouse.page)).toBeHidden();
	await expect(finger.page.locator("html")).not.toHaveClass(/dark/);

	await ownTiles(finger.page).scrollIntoViewIfNeeded();
	await finger.page.screenshot({
		path: testInfo.outputPath("live-table-820-light-finger.png"),
	});
	await mouse.page.screenshot({
		path: testInfo.outputPath("live-table-820-light-mouse.png"),
	});

	await ownTiles(finger.page).tap();
	await expect(ownTiles(finger.page)).toHaveCount(0);
	await finger.api.send("POST", `${TABLES}/${table}/actions`, {
		type: "cancel",
	});
});

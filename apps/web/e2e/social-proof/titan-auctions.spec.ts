// Titan's own auctions (#244) on a desktop and a phone: staff put an item up,
// two players bid on it, a late bid sets the clock back to 5:00, and the
// winner gets one item for the held credits. A cancelled auction gives the
// held bid back, and one that has not started takes no bids.
import { expect, type Page, test } from "@playwright/test";

import { type Api, clearRewards, me } from "../flows/helpers";
import { inDatabase, signIn } from "../two-step/kit";
import {
	onlyLocal,
	openScreen,
	pressToOpen,
	type Screen,
	SLOW,
	WIDTHS,
	write,
} from "./kit";

const STAFF_PAGE = "/admin/commerce/auctions";
const STAFF_API = "/api/admin/auctions";
const FLAG = "/api/admin/flags/houseAuctions";
const ITEM = "Sandvich";
/** The starting bid in cents. */
const START = 100;
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
/** Pages keep the switch for a while after it is turned. */
const SHARED = { intervals: [3000], timeout: 120_000 };
const BID = /\(from/;
const PLACE = /^Place bid of/;

interface StaffAuction {
	currentBid: number | null;
	endsAt: string;
	id: string;
	item: { id: string };
	status: string;
}

const SET_END = `
	const { matchedCount } = await db.MarketAuctionModel.collection.updateOne(
		{ _id: new db.mongoose.Types.ObjectId(process.env.AUCTION) },
		{ $set: { endsAt: new Date(Date.now() + Number(process.env.LEFT)) } }
	);
	if (matchedCount !== 1) {
		throw new Error("no such auction");
	}
`;
/** What the job of every minute does, twice: the second finds nothing. */
const CLOSE_TWICE = `
	const { closeAuction } = await import("./src/services/market/auction-close");
	const id = new db.mongoose.Types.ObjectId(process.env.AUCTION);
	const first = await closeAuction(id, new Date());
	const second = await closeAuction(id, new Date());
	console.log("closed=" + first?.status + "," + second);
`;

const pageOf = (id: string) => `/market/auctions/${id}`;

/**
 * The credits this auction holds of the player or took for good, in cents. Not
 * the balance: walks beside this one buy things with the same players (#2875).
 */
async function spentOn(api: Api, id: string): Promise<number> {
	const { body, status } = await api.get<{
		items: { delta: number; href: string | null }[];
	}>("/api/commerce/ledger?currency=credits&limit=100");
	expect(status).toBe(200);
	return body.items
		.filter(({ href }) => href === pageOf(id))
		.reduce((sum, { delta }) => sum - delta, 0);
}

/** As if the auction ends `left` milliseconds from now. */
const endsIn = (id: string, left: number) =>
	inDatabase("move the end of an auction", SET_END, {
		AUCTION: id,
		KEY: "root",
		LEFT: String(left),
	});

async function auctionOf(root: Screen, id: string): Promise<StaffAuction> {
	const { body, status } = await root.api.get<{ auctions: StaffAuction[] }>(
		STAFF_API
	);
	expect(status).toBe(200);
	const found = body.auctions.find((auction) => auction.id === id);
	if (!found) {
		throw new Error(`no auction ${id}`);
	}
	return found;
}

/** How many of the item the player has. */
async function owned(api: Api): Promise<number> {
	const { body, status } = await api.get<{
		items: { count: number; name: string }[];
	}>(`/api/inventory/users/me/items?search=${ITEM}&limit=500`);
	expect(status).toBe(200);
	return body.items
		.filter(({ name }) => name === ITEM)
		.reduce((sum, { count }) => sum + count, 0);
}

const rowOf = (page: Page, id: string) =>
	page
		.getByRole("table", { name: "Titan auctions" })
		.getByRole("row")
		.filter({ has: page.locator(`a[href="${pageOf(id)}"]`) });

/** Staff pick the item, the starting bid and the end. */
async function putUp(root: Screen): Promise<StaffAuction> {
	const { page, press, shoot } = root;
	const pick = page.getByRole("button", { name: "Pick an item" });
	await expect(async () => {
		await page.goto(STAFF_PAGE);
		await expect(pick).toBeVisible({ timeout: 5000 });
	}).toPass(SHARED);
	const picker = page.getByRole("dialog", { name: "Item to auction" });
	await pressToOpen(root, pick, picker);
	await picker.getByPlaceholder("Search name or type").fill(ITEM);
	const tile = picker
		.getByRole("listitem")
		.filter({ has: page.getByText(ITEM, { exact: true }) })
		.getByRole("button")
		.first();
	await expect(tile).toBeVisible(SLOW);
	await press(tile);
	await expect(picker).toBeHidden(SLOW);
	await expect(page.getByRole("button", { name: "Change item" })).toBeVisible();
	await page.getByLabel("Starting bid ($)").fill("1.00");
	await press(page.getByRole("button", { name: "End 1 day after the start" }));
	await shoot("244-form");
	const made = page.waitForResponse(
		(res) =>
			new URL(res.url()).pathname === STAFF_API &&
			res.request().method() === "POST"
	);
	await press(page.getByRole("button", { name: "Put up for auction" }));
	const answer = await made;
	expect(answer.status(), await answer.text()).toBe(201);
	const auction = (await answer.json()) as StaffAuction;
	const row = rowOf(page, auction.id);
	await expect(row).toContainText("Running", SLOW);
	await expect(row).toContainText("Starting bid");
	await row.scrollIntoViewIfNeeded();
	await shoot("244-staff-list");
	return auction;
}

/** The player bids the lowest amount there is, and leads; the bid in cents. */
async function bidLowest(player: Screen, root: Screen, id: string) {
	const { api, page, press } = player;
	await page.goto(pageOf(id));
	const dialog = page.getByRole("dialog", { name: "Place a bid" });
	await pressToOpen(player, page.getByRole("button", { name: BID }), dialog);
	const place = dialog.getByRole("button", { name: PLACE });
	// On the screen without scrolling the drawer (#2635).
	await expect(place).toBeInViewport(SLOW);
	await press(place);
	await expect(page.getByText("You lead", { exact: true })).toBeVisible(SLOW);
	const bid = (await auctionOf(root, id)).currentBid ?? 0;
	expect(bid).toBeGreaterThanOrEqual(START);
	// Held at once, and no more than the bid.
	expect(await spentOn(api, id)).toBe(bid);
	return bid;
}

/** From the first bid to the won item. */
async function sell(root: Screen, first: Screen, second: Screen) {
	const { id } = await putUp(root);
	const had = await owned(first.api);

	const tile = first.page.locator(`a[href="${pageOf(id)}"]`).first();
	await expect(async () => {
		await first.page.goto("/market/auctions");
		await expect(tile).toBeVisible({ timeout: 5000 });
	}).toPass(SHARED);
	await expect(tile).toContainText("By Titan");
	await tile.scrollIntoViewIfNeeded();
	await first.shoot("244-market");
	expect(await bidLowest(first, root, id)).toBe(START);
	await first.shoot("244-leading");

	expect(await bidLowest(second, root, id)).toBeGreaterThan(START);
	// The bid that was beaten is back.
	expect(await spentOn(first.api, id)).toBe(0);
	await first.page.reload();
	await expect(
		first.page.getByText("You were outbid", { exact: true })
	).toBeVisible(SLOW);
	await first.shoot("244-outbid");

	endsIn(id, 2 * MINUTE_MS);
	const paid = await bidLowest(first, root, id);
	const left = Date.parse((await auctionOf(root, id)).endsAt) - Date.now();
	expect(left).toBeGreaterThan(4 * MINUTE_MS);
	expect(left).toBeLessThanOrEqual(5 * MINUTE_MS);
	await expect(
		first.page.getByText("the clock went back to 5:00").first()
	).toBeVisible(SLOW);
	await first.shoot("244-late-bid");
	expect(await spentOn(second.api, id)).toBe(0);

	endsIn(id, -1000);
	const said = inDatabase("end an auction", CLOSE_TWICE, {
		AUCTION: id,
		KEY: "root",
	});
	expect(said).toContain("closed=sold,null");
	expect(await owned(first.api)).toBe(had + 1);
	expect(await spentOn(first.api, id)).toBe(paid);
	expect(await spentOn(second.api, id)).toBe(0);
	await first.page.reload();
	await expect(first.page.getByText("You won", { exact: true })).toBeVisible(
		SLOW
	);
	await first.shoot("244-won");
	await root.page.reload();
	const row = rowOf(root.page, id);
	await expect(row).toContainText("Sold", SLOW);
	await row.scrollIntoViewIfNeeded();
	await root.shoot("244-staff-sold");
}

/** One with a bid is cancelled on the staff page: the bid comes back once. */
async function cancel(root: Screen, player: Screen, itemId: string) {
	const { page, press, shoot } = root;
	const { id } = await write<StaffAuction>(root.api, "POST", STAFF_API, {
		endsAt: new Date(Date.now() + DAY_MS).toISOString(),
		itemId,
		startPrice: "1.00",
		startsAt: null,
	});
	await bidLowest(player, root, id);
	await page.reload();
	const sure = page.getByRole("alertdialog");
	const button = rowOf(page, id).getByRole("button", { name: "Cancel" });
	await pressToOpen(root, button, sure);
	await expect(sure).toContainText("goes back to its bidder at once");
	await shoot("244-cancel");
	await press(sure.getByRole("button", { name: "Cancel auction" }));
	await expect(rowOf(page, id)).toContainText("Cancelled", SLOW);
	expect(await spentOn(player.api, id)).toBe(0);
}

/** One that starts tomorrow shows its start, and takes no bid until then. */
async function plan(root: Screen, player: Screen, itemId: string) {
	const { id } = await write<StaffAuction>(root.api, "POST", STAFF_API, {
		endsAt: new Date(Date.now() + 2 * DAY_MS).toISOString(),
		itemId,
		startPrice: "1.00",
		startsAt: new Date(Date.now() + DAY_MS).toISOString(),
	});
	const { api, page, shoot } = player;
	await page.goto(pageOf(id));
	await expect(page.getByText("Starts in", { exact: true })).toBeVisible(SLOW);
	await expect(page.getByRole("button", { name: BID })).toHaveCount(0);
	await shoot("244-planned");
	const refused = await api.send("POST", `/api/market/auctions/${id}/bids`, {
		amount: "5.00",
	});
	expect(refused.status).toBe(409);
	expect(await spentOn(api, id)).toBe(0);
	await write(root.api, "POST", `${STAFF_API}/${id}/cancel`, {});
}

test("staff sell an item for Titan at auction (#244)", async ({ browser }) => {
	test.setTimeout(900_000);
	onlyLocal();
	for (const width of WIDTHS) {
		await test.step(width, async () => {
			const root = await openScreen(browser, "admin", width);
			await signIn(root.context, "root");
			await clearRewards(root.api);
			const first = await openScreen(browser, "user", width);
			const second = await openScreen(browser, "user2", width);
			await write(root.api, "PUT", FLAG, { enabled: true });
			try {
				for (const { api } of [first, second]) {
					const { user } = await me(api);
					await write(root.api, "POST", `/api/admin/users/${user.id}/balance`, {
						amount: 5000,
						currency: "credits",
						note: "To bid with",
					});
				}
				await sell(root, first, second);
				const { body } = await root.api.get<{ auctions: StaffAuction[] }>(
					STAFF_API
				);
				const itemId = body.auctions[0]?.item.id ?? "";
				await cancel(root, second, itemId);
				await plan(root, second, itemId);
			} finally {
				await write(root.api, "PUT", FLAG, { enabled: false });
				await Promise.all(
					[first, second, root].map(({ context }) => context.close())
				);
			}
		});
	}
});

// `!market` (titantf/titan#1954): browsing and searching, buying a listing at
// the confirmed price exactly once, and taking an own listing down.
//
// Run: bun test src/services/game/player-menus/market.test.ts
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
	InventoryItemModel,
	LedgerEntryModel,
	MarketListingModel,
	ProfileModel,
	RateLimitModel,
	StoreItemModel,
	UserModel,
	WelcomeBoostModel,
} from "@hype/db";
import { PlayerMenuActResponse, PlayerMenuScreen } from "@hype/game-contract";

import type { App } from "../../../app";
import { giveWeapon, makeItem } from "../../market/market.fixtures";
import { clearCache } from "../../stats/cache";
import {
	A,
	B,
	getJson,
	PLAYERS_CHAT_MODELS,
	resetPlayersChat,
} from "../players-chat/testing";
import { setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

const NOBODY = "0".repeat(24);
const DAY_MS = 86_400_000;

let app: App;
let sim: SimServer;

beforeAll(async () => {
	app = await setupGameTests([
		...PLAYERS_CHAT_MODELS,
		"IdempotencyRecord",
		"InventoryItem",
		"MarketListing",
		"MarketSale",
		"RateLimit",
	]);
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
	sim = await createSimServer(app);
	sim.connect(A);
	sim.connect(B);
	await sim.flush();
	await WelcomeBoostModel.deleteMany({});
	await Promise.all([give(1200), give(0, B)]);
	clearCache("market:");
});

const give = (credits: number, steamId = A) =>
	ProfileModel.updateOne({ steamId }, { $set: { credits } });

async function profileOf(steamId = A) {
	const profile = await ProfileModel.findOne({ steamId }).lean();
	if (!profile?.userId) {
		throw new Error(`no profile for ${steamId}`);
	}
	return { credits: profile.credits ?? 0, userId: profile.userId };
}

const newItem = async (name?: string) =>
	String((await makeItem(1000, name))._id);

/** A listing as the website stores it; B sells unless told otherwise. */
async function list(
	itemId: string,
	price: number,
	more: { forItems?: boolean; steamId?: string } = {}
): Promise<string> {
	const { forItems = false, steamId = B } = more;
	const { userId } = await profileOf(steamId);
	const listing = await MarketListingModel.create({
		forItems,
		itemId,
		price,
		sellerId: userId,
		sellerSteamId: steamId,
		snapshot: { quantity: 1 },
		status: "active",
	});
	clearCache("market:");
	return String(listing._id);
}

const pathOf = (page: string, steamId = A) =>
	`/players/${steamId}/menus/market?page=${encodeURIComponent(page)}`;

async function read(page = "", steamId = A): Promise<PlayerMenuScreen> {
	const { body, status } = await getJson(sim, pathOf(page, steamId));
	expect(status).toBe(200);
	return PlayerMenuScreen.parse(body);
}

const linesOf = ({ rows }: PlayerMenuScreen) =>
	rows.map(({ id, text }) => [id, text]);

const bodyOf = (action: string, more: Record<string, unknown> = {}) => ({
	action,
	key: crypto.randomUUID(),
	menu: "market",
	page: "",
	steamId: A,
	...more,
});

const pick = (action: string, more: Record<string, unknown> = {}) =>
	sim.request("POST", "/player-menu", bodyOf(action, more));

async function done(answer: Response) {
	expect(answer.status).toBe(200);
	return PlayerMenuActResponse.parse(await answer.json());
}

async function codeOf(answer: Response): Promise<string> {
	const body = (await answer.json()) as { error: { code: string } };
	return `${answer.status} ${body.error.code}`;
}

/** What a player would confirm on the page of a listing. */
async function rowOf(listingId: string) {
	const [row] = (await read(`l:${listingId}`)).rows;
	if (row?.kind !== "act") {
		throw new Error("no action on the listing");
	}
	return row;
}

const actionOf = async (listingId: string) => (await rowOf(listingId)).id;

const copiesOf = async () =>
	InventoryItemModel.countDocuments({ userId: (await profileOf()).userId });

const debits = () =>
	LedgerEntryModel.countDocuments({
		delta: { $lt: 0 },
		reason: "market.listing.buy",
	});

async function expectNotBought(credits = 1200) {
	expect((await profileOf()).credits).toBe(credits);
	expect(await copiesOf()).toBe(0);
	expect(await debits()).toBe(0);
}

async function expectBoughtOnce() {
	expect((await profileOf()).credits).toBe(700);
	expect((await profileOf(B)).credits).toBe(500);
	expect(await copiesOf()).toBe(1);
	expect(await debits()).toBe(1);
}

describe("the pages", () => {
	test("the first page: balance and one row per item, at its lowest price", async () => {
		expect((await read()).text).toContain("Nothing is for sale right now.");
		const hat = await newItem();
		await list(hat, 700);
		await list(hat, 500);
		await list(await newItem("Swap Hat"), 0, { forItems: true });
		const screen = await read();
		expect(screen).toMatchObject({ site: "/market", title: "Market" });
		expect(screen.text).toContain("You have $12.00.");
		expect(linesOf(screen)).toEqual([
			["mine", "Your listings"],
			["search", "Search by name"],
			["b:p:1", "Cheapest first"],
			["types", "By type"],
			[`i:${hat}`, "$5.00: Rare Cool Hat"],
		]);
		expect((await read("", B)).text).toContain("You have $0.00.");
	});

	test("cheapest first, by type, and the text after the command", async () => {
		const [dear, cheap] = [await newItem(), await newItem("Red Trail")];
		await list(cheap, 300);
		await list(dear, 500);
		const both = [
			[`i:${cheap}`, "$3.00: Rare Red Trail"],
			[`i:${dear}`, "$5.00: Rare Cool Hat"],
		];
		expect(linesOf(await read("b:p:1"))).toEqual(both);
		expect(linesOf(await read("b:r:1"))).toHaveLength(2);
		const [type] = (await read("types")).rows;
		expect(type?.id).toBe("b:p:1:Miscellaneous");
		expect(linesOf(await read(type?.id))).toEqual(both);
		expect(linesOf(await read("find:cool"))).toEqual(both.slice(1));
		expect((await read("find:nothing like it")).text).toContain(
			"Nothing with this name is for sale."
		);
		expect((await read("find: ")).title).toBe("Market");
	});

	test("the search row shows what the player typed", async () => {
		const hat = await newItem();
		await list(hat, 500);
		const { screen } = await done(await pick("search", { text: " cool " }));
		expect(screen.page).toBe("find:cool");
		expect(linesOf(screen)).toEqual([[`i:${hat}`, "$5.00: Rare Cool Hat"]]);
		expect(await codeOf(await pick("search", { text: " " }))).toBe(
			"400 BAD_REQUEST"
		);
	});

	test("an item: its listings for credits, the cheapest first", async () => {
		const hat = await newItem();
		const dear = await list(hat, 700);
		const own = await list(hat, 600, { steamId: A });
		const cheap = await list(hat, 500);
		await list(hat, 100, { forItems: true });
		const screen = await read(`i:${hat}`);
		expect(screen.site).toBe(`/market/${hat}`);
		expect(linesOf(screen)).toEqual([
			[`l:${cheap}`, "$5.00: from Player 0102"],
			[`l:${own}`, "$6.00: Yours"],
			[`l:${dear}`, "$7.00: from Player 0102"],
		]);
	});

	test("an item that was switched off: no buy row, the seller takes it down (#2019)", async () => {
		const hat = await newItem();
		const theirs = await list(hat, 500);
		const own = await list(hat, 600, { steamId: A });
		await StoreItemModel.updateOne(
			{ _id: hat },
			{ $set: { isMarketable: false, isTradable: false } }
		);
		clearCache("market:");
		const line = "This item can't be traded any more.";
		expect((await read()).text).toContain("Nothing is for sale right now.");
		const item = await read(`i:${hat}`);
		expect(item.text).toContain(line);
		expect(linesOf(item)).toEqual([[`l:${own}`, "$6.00: Yours"]]);
		const other = await read(`l:${theirs}`);
		expect(other.rows).toEqual([]);
		expect(other.text).toContain(line);
		expect(other.text).not.toContain("Price:");
		expect((await rowOf(own)).id).toBe(`take:${own}`);
	});

	test("a listing: price, seller and the exact confirm", async () => {
		const id = await list(await newItem(), 500);
		const { rows, text } = await read(`l:${id}`);
		expect(text).toStartWith("Rare Cool Hat");
		expect(text).toContain("Price: $5.00");
		expect(text).toContain("You have $12.00.");
		expect(text).toContain("Seller: Player 0102");
		expect(rows[0]).toMatchObject({
			confirm:
				"You pay $5.00 now. Your balance after that: $7.00. The item goes to your inventory. Buy Rare Cool Hat?",
			id: `buy:${id}:500`,
			off: false,
			yes: "Pay $5.00",
		});
	});

	test("the buy row is off with the reason: money, a new account", async () => {
		const id = await list(await newItem(), 1500);
		const poor = await read(`l:${id}`);
		expect(poor.rows[0]?.off).toBe(true);
		expect(poor.text).toContain("You need $3.00 more.");
		await give(2000);
		await WelcomeBoostModel.create({
			creditPct: 50,
			endsAt: new Date(Date.now() + 3 * DAY_MS),
			kind: "new",
			pct: 50,
			startCents: 100,
			startsAt: new Date(Date.now() - DAY_MS),
			steamId: A,
			userId: (await profileOf()).userId,
		});
		const held = await read(`l:${id}`);
		expect(held.rows[0]?.off).toBe(true);
		expect(held.text).toContain("New accounts can spend credits");
		expect(await codeOf(await pick(`buy:${id}:1500`))).toBe(
			"403 NEW_ACCOUNT_HOLD"
		);
		await expectNotBought(2000);
	});

	test.each(["nope", "b:x:1", "b:p:0", "i:1", `i:${NOBODY}`, `l:${NOBODY}`])(
		"page %p is not there",
		async (page) => {
			expect(await codeOf(await sim.request("GET", pathOf(page)))).toBe(
				"404 NOT_FOUND"
			);
		}
	);
});

describe("buying", () => {
	test("charges the price once, however often the confirm is sent", async () => {
		const hat = await newItem();
		const action = await actionOf(await list(hat, 500));
		const key = crypto.randomUUID();
		const { message, screen } = await done(await pick(action, { key }));
		expect(message).toBe(
			"Bought for $5.00, you have $7.00 left: Rare Cool Hat"
		);
		expect(screen.page).toBe(`i:${hat}`);
		expect(screen.text).toContain("Nobody sells this for credits right now.");
		await expectBoughtOnce();
		await done(await pick(action, { key }));
		const again = await done(await pick(action));
		expect(again.message).toContain("Nothing more was charged.");
		await expectBoughtOnce();
	});

	test("the same confirm in two requests at once buys once", async () => {
		const action = await actionOf(await list(await newItem(), 500));
		const answers = await Promise.all([pick(action), pick(action)]);
		expect(answers.map(({ status }) => status)).toContain(200);
		await expectBoughtOnce();
	});

	test.each([
		["409 SOLD", { status: "sold" as const }],
		["409 SOLD", { status: "removed" as const }],
		["409 PRICE_CHANGED", { price: 400 }],
		["409 PRICE_CHANGED", { price: 600 }],
	])("%s, not charged: %p by now", async (code, change) => {
		const id = await list(await newItem(), 500);
		const action = await actionOf(id);
		await MarketListingModel.updateOne({ _id: id }, { $set: change });
		expect(await codeOf(await pick(action))).toBe(code);
		await expectNotBought();
	});

	test("a kept weapon: bought as shown, not when far more worn by then (#6792)", async () => {
		const itemId = await newItem();
		const id = await list(itemId, 500);
		const change = (fields: Record<string, unknown>) =>
			MarketListingModel.updateOne({ _id: id }, { $set: fields });
		const { userId } = await profileOf(B);
		const { weapon } = await giveWeapon({ steamId: B, userId }, itemId);
		await change({ "snapshot.weapon": weapon });
		const action = await actionOf(id);
		expect(action).toEndWith(":500:100");
		await change({ "snapshot.weapon.durability": 450 });
		expect(await codeOf(await pick(action))).toBe("409 LISTING_CHANGED");
		await expectNotBought();
		await done(await pick(await actionOf(id)));
		await expectBoughtOnce();
	});

	test("the money was spent after the confirm", async () => {
		const id = await list(await newItem(), 500);
		const action = await actionOf(id);
		await give(499);
		expect(await (await pick(action)).text()).toContain(
			"You do not have $5.00. Nothing was charged."
		);
		await expectNotBought(499);
		await read(`l:${id}`);
	});

	test("made up actions buy nothing", async () => {
		const hat = await newItem();
		const own = await list(hat, 500, { steamId: A });
		const swap = await list(hat, 500, { forItems: true });
		const id = await list(hat, 500);
		const codes = [
			["buy:everything", "404 NOT_FOUND"],
			[`buy:${id}`, "404 NOT_FOUND"],
			[`buy:${id}:0`, "404 NOT_FOUND"],
			[`buy:${id}:1`, "409 PRICE_CHANGED"],
			[`buy:${NOBODY}:500`, "409 SOLD"],
			[`buy:${own}:500`, "409 OWN_LISTING"],
			[`buy:${swap}:500`, "409 ITEMS_REQUIRED"],
		] as const;
		const answers = await Promise.all(
			codes.map(async ([action]) => codeOf(await pick(action)))
		);
		expect(answers).toEqual(codes.map(([, code]) => code));
		await expectNotBought();
	});

	test("purchases on the website count for the same limit", async () => {
		const action = await actionOf(await list(await newItem(), 500));
		await RateLimitModel.create({
			count: 30,
			key: `market.buy:u:${String((await profileOf()).userId)}`,
			resetAt: new Date(Date.now() + 60_000),
		});
		expect(await codeOf(await pick(action))).toBe("429 RATE_LIMITED");
		await expectNotBought();
	});
});

describe("own listings", () => {
	test("taking one down returns the item once", async () => {
		const id = await list(await newItem(), 500, { steamId: A });
		const mine = await read("mine");
		expect(linesOf(mine)).toEqual([[`l:${id}`, "$5.00: Rare Cool Hat"]]);
		expect(mine.text).toContain("1 of 5 shelves in use.");
		const row = await rowOf(id);
		expect(row.id).toBe(`take:${id}`);
		expect(row.confirm).toEndWith("Take down Rare Cool Hat?");
		const { message, screen } = await done(await pick(row.id));
		expect(message).toBe("Back in your inventory: Rare Cool Hat");
		expect(screen.text).toContain("You have no items listed.");
		const again = await done(await pick(row.id));
		expect(again.message).toBe("This listing is down already.");
		expect(await copiesOf()).toBe(1);
		expect((await profileOf()).credits).toBe(1200);
	});

	test("not one of another player, nor one that was sold", async () => {
		const hat = await newItem();
		const other = await list(hat, 500);
		const sold = await list(hat, 500, { steamId: A });
		const change = { $set: { status: "sold" as const } };
		await MarketListingModel.updateOne({ _id: sold }, change);
		expect(await codeOf(await pick(`take:${other}`))).toBe("404 NOT_FOUND");
		expect(await codeOf(await pick(`take:${sold}`))).toBe("409 SOLD");
		expect(await copiesOf()).toBe(0);
	});
});

test("not for a player who is elsewhere, a community server or a banned account", async () => {
	const body = bodyOf(await actionOf(await list(await newItem(), 500)));
	const elsewhere = await createSimServer(app);
	const community = await createSimServer(app, { trust: "community" });
	await UserModel.updateOne({ steamId: A }, { $set: { banned: true } });
	const send = (from: SimServer) => from.request("POST", "/player-menu", body);
	expect(await codeOf(await send(elsewhere))).toBe("403 NOT_PRESENT");
	expect((await send(community)).status).toBe(403);
	expect(await codeOf(await send(sim))).toBe("403 FORBIDDEN");
	await expectNotBought();
});

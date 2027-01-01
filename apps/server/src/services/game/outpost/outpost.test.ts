// The Outpost of the game API (#1372, #1379): `GET /api/game/v1/outpost` for
// the `!outpost` menu and `!trade`, and `GET /api/game/v1/outpost/:kind/:id` for one
// listing in full.
//   bun test apps/server/src/services/game/outpost/outpost.test.ts
import { describe, expect, test } from "bun:test";
import type { ItemPrice } from "@hype/contracts/tf2-trading/item-price";
import type { Listing } from "@hype/contracts/tf2-trading/listing";
import {
	InventoryItemModel,
	ProfileModel,
	StoreItemModel,
	Tf2ListingModel,
	TradePostModel,
} from "@hype/db";
import {
	OutpostListingResponse,
	OutpostListResponse,
} from "@hype/game-contract";
import {
	key,
	offerLink,
	scattergun,
	unusualCaptain,
} from "../../tf2/trading/testing/board";
import { createSimServer, type SimServer } from "../testing/sim";
import { sideText, sideView, tf2Sides } from "./side";
import {
	AWAY,
	BUYER,
	outpostSite,
	SELLER,
	serverWithPlayers,
	tf2Listing,
	titanPost,
} from "./testing/posts";

const site = outpostSite();

async function list(sim: SimServer, query = ""): Promise<OutpostListResponse> {
	const res = await sim.request("GET", `/outpost${query}`);
	expect(res.status).toBe(200);
	return OutpostListResponse.parse(await res.json());
}

const nameOf = (steamId: string, name: string) =>
	ProfileModel.updateOne({ steamId }, { $set: { name } });

const idsOf = ({ items }: OutpostListResponse): string[] =>
	items.map((item) => item.id);

describe("GET /outpost", () => {
	test("both kinds in one list, latest bump first, page by page", async () => {
		const sim = await serverWithPlayers(site());
		expect(await list(sim)).toEqual({ items: [], nextCursor: null });

		const oldest = await tf2Listing(SELLER, 30);
		const middle = await titanPost(SELLER, 20);
		const newest = await tf2Listing(BUYER, 10);
		expect(idsOf(await list(sim))).toEqual([newest, middle.id, oldest]);

		const first = await list(sim, "?limit=2");
		expect(idsOf(first)).toEqual([newest, middle.id]);
		const rest = await list(sim, `?limit=2&cursor=${first.nextCursor}`);
		expect(idsOf(rest)).toEqual([oldest]);
		expect(rest.nextCursor).toBeNull();
	});

	test("a row names the trader, a few items of both sides, its page and its Steam offer link", async () => {
		const sim = await serverWithPlayers(site());
		const titan = await titanPost(SELLER, 5);
		const tf2 = await tf2Listing(BUYER, 10);
		const { items } = await list(sim, "?width=80");
		expect(items[0]).toMatchObject({
			has: "Unusual Team Captain",
			id: titan.id,
			kind: "titan",
			link: `/market/posts/${titan.code}`,
			steamOfferUrl: "",
			trader: { steamId: SELLER },
			wants: "2 gems, Offers",
		});
		expect(items[1]).toMatchObject({
			id: tf2,
			kind: "tf2",
			link: `/outpost/${tf2}`,
			steamOfferUrl: offerLink(BUYER),
			trader: { steamId: BUYER },
		});
		expect(items[1]?.has).toContain("Burning Flames Team Captain");
		expect(items[1]?.wants).toContain("any unusual");
	});

	test("a want with an emoji where its text is cut ends in whole characters", async () => {
		const sim = await serverWithPlayers(site());
		const id = await tf2Listing(BUYER, 10);
		const start = "x".repeat(17);
		await Tf2ListingModel.updateOne(
			{ _id: id },
			{ $set: { wants: [{ kind: "offers", text: `${start}😀 offers` }] } }
		);
		const { items } = await list(sim);
		// The game servers' JSON reader refuses a page with half a character.
		expect(items.map(({ wants }) => wants)).toEqual([`${start}...`]);
	});

	test("filters: kind, one trader, players on this server", async () => {
		const sim = await serverWithPlayers(site());
		const titan = await titanPost(SELLER, 5);
		const tf2 = await tf2Listing(BUYER, 10);
		const away = await tf2Listing(AWAY, 1);
		expect(idsOf(await list(sim, "?kind=titan"))).toEqual([titan.id]);
		expect(idsOf(await list(sim, "?kind=tf2"))).toEqual([away, tf2]);
		expect(idsOf(await list(sim, `?trader=${BUYER}`))).toEqual([tf2]);
		expect(idsOf(await list(sim, "?here=1"))).toEqual([titan.id, tf2]);
		expect(idsOf(await list(sim, `?here=1&trader=${AWAY}`))).toEqual([]);
	});

	test("by name: a trader on no server, the whole name before a part of it", async () => {
		const sim = await serverWithPlayers(site());
		const away = await tf2Listing(AWAY, 10);
		const buyer = await tf2Listing(BUYER, 1);
		expect(idsOf(await list(sim, "?name=AWAY"))).toEqual([away]);
		expect(idsOf(await list(sim, "?name=uye"))).toEqual([buyer]);
		await nameOf(BUYER, "Away team");
		expect(idsOf(await list(sim, "?name=away"))).toEqual([away]);
		expect(idsOf(await list(sim, "?name=away%20t"))).toEqual([buyer]);
		// Seller has no listing.
		expect(idsOf(await list(sim, "?name=seller"))).toEqual([]);
	});

	test("by item: on either side, in both collections, page by page", async () => {
		const sim = await serverWithPlayers(site());
		const tf2 = await tf2Listing(BUYER, 30);
		const titan = await titanPost(SELLER, 20);
		const away = await tf2Listing(AWAY, 10);
		expect(idsOf(await list(sim, "?item=team%20captain"))).toEqual([
			away,
			titan.id,
			tf2,
		]);
		// Wanted by the TF2 listings, on neither side of the titan post.
		expect(idsOf(await list(sim, "?item=key"))).toEqual([away, tf2]);
		expect(idsOf(await list(sim, "?item=captain&kind=titan"))).toEqual([
			titan.id,
		]);
		expect(idsOf(await list(sim, `?item=captain&trader=${BUYER}`))).toEqual([
			tf2,
		]);
		const first = await list(sim, "?item=CAPTAIN&limit=2");
		expect(idsOf(first)).toEqual([away, titan.id]);
		const rest = await list(
			sim,
			`?item=CAPTAIN&limit=2&cursor=${first.nextCursor}`
		);
		expect(idsOf(rest)).toEqual([tf2]);
		expect(rest.nextCursor).toBeNull();
	});

	test("an item nobody lists finds nothing, and its text is no pattern", async () => {
		const sim = await serverWithPlayers(site());
		await titanPost(SELLER, 20);
		await tf2Listing(BUYER, 10);
		const answers = await Promise.all(
			["rocket launcher", "no such item", ".*", "$ne", "帽子"].map((item) =>
				list(sim, `?item=${encodeURIComponent(item)}`)
			)
		);
		for (const answer of answers) {
			expect(answer).toEqual({ items: [], nextCursor: null });
		}
		const tooLong = await sim.request("GET", `/outpost?item=${"a".repeat(61)}`);
		expect(tooLong.status).toBe(400);
	});

	test("closed, hidden and sold out listings are left out", async () => {
		const sim = await serverWithPlayers(site());
		const sold = await titanPost(SELLER, 5);
		await InventoryItemModel.deleteOne({ _id: sold.itemId });
		const hidden = await tf2Listing(BUYER, 10);
		await Tf2ListingModel.updateOne(
			{ _id: hidden },
			{ $set: { hidden: true } }
		);
		const closed = await tf2Listing(BUYER, 15);
		await Tf2ListingModel.updateOne(
			{ _id: closed },
			{ $set: { status: "closed" } }
		);
		expect(idsOf(await list(sim))).toEqual([]);
		const answers = await Promise.all(
			[
				`/outpost/titan/${sold.id}`,
				`/outpost/tf2/${hidden}`,
				`/outpost/tf2/${closed}`,
				`/outpost/tf2/${sold.id}`,
			].map((path) => sim.request("GET", path))
		);
		expect(answers.map((res) => res.status)).toEqual([404, 404, 404, 404]);
	});

	test("a post whose item can't be traded any more is left out (#2019)", async () => {
		const sim = await serverWithPlayers(site());
		const post = await titanPost(SELLER, 5);
		expect(idsOf(await list(sim))).toEqual([post.id]);
		const copy = await InventoryItemModel.findById(post.itemId).lean();
		await StoreItemModel.updateOne(
			{ _id: copy?.itemId },
			{ $set: { isTradable: false } }
		);
		expect(idsOf(await list(sim))).toEqual([]);
	});

	test("a post whose item can't be traded any more stays for its gems", async () => {
		const sim = await serverWithPlayers(site());
		const post = await titanPost(SELLER, 5);
		await TradePostModel.updateOne({ _id: post.id }, { $set: { hasGems: 5 } });
		const copy = await InventoryItemModel.findById(post.itemId).lean();
		await StoreItemModel.updateOne(
			{ _id: copy?.itemId },
			{ $set: { isTradable: false } }
		);
		const { items } = await list(sim);
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({ has: "5 gems", id: post.id });
		const path = `/outpost/titan/${post.id}`;
		expect((await sim.request("GET", path)).status).toBe(200);
		// Sold since: the sweep closes the post, gems or not.
		await InventoryItemModel.deleteOne({ _id: post.itemId });
		expect(idsOf(await list(sim))).toEqual([]);
		expect((await sim.request("GET", path)).status).toBe(404);
	});

	test("needs a game server token, a real cursor and a SteamID64", async () => {
		const sim = await createSimServer(site());
		expect((await site().request("/api/game/v1/outpost")).status).toBe(401);
		const answers = await Promise.all(
			["cursor=nonsense", "trader=1", "limit=50"].map((query) =>
				sim.request("GET", `/outpost?${query}`)
			)
		);
		expect(answers.map((res) => res.status)).toEqual([400, 400, 400]);
	});
});

describe("GET /outpost/:kind/:id", () => {
	test("every item of both sides with its quantity, and when it was posted", async () => {
		const sim = await serverWithPlayers(site());
		const id = await tf2Listing(BUYER, 10);
		const res = await sim.request("GET", `/outpost/tf2/${id}`);
		expect(res.status).toBe(200);
		const listing = OutpostListingResponse.parse(await res.json());
		expect(listing).toMatchObject({
			id,
			kind: "tf2",
			trader: { steamId: BUYER },
		});
		expect(listing.has.lines.map((line) => line.quantity)).toEqual([1, 2]);
		expect(listing.has.lines[0]?.name).toContain("Burning Flames");
		expect(listing.wants.lines[0]).toMatchObject({ quantity: 65 });
		expect(listing.wants.lines[1]?.name).toBe("any unusual");
		expect(listing.postedAt).toBeGreaterThan(0);
	});

	test("a titan post by its id", async () => {
		const sim = await serverWithPlayers(site());
		const { id } = await titanPost(SELLER, 10);
		const res = await sim.request("GET", `/outpost/titan/${id}`);
		const listing = OutpostListingResponse.parse(await res.json());
		expect(listing.has.lines).toEqual([
			{ name: "Unusual Team Captain", price: "", quantity: 1 },
		]);
		expect(listing.wants.lines.map((line) => line.name)).toEqual([
			"2 gems",
			"Offers",
		]);
	});
});

describe("prices", () => {
	const price = (scrap: number, source: ItemPrice["source"]): ItemPrice => ({
		gems: 0,
		keyScrap: 600,
		listings: 0,
		scrap,
		source,
	});
	const listing: Listing = {
		bumpedAt: "2026-01-01T00:00:00.000Z",
		closedAt: null,
		commentCount: 0,
		createdAt: "2026-01-01T00:00:00.000Z",
		haves: [
			{ ...unusualCaptain("1"), price: price(39_000, "listings") },
			{ ...scattergun("2"), price: price(9, "listings") },
			{ ...scattergun("3"), price: price(9, "listings") },
		],
		hidden: false,
		hiddenReason: null,
		id: "0".repeat(24),
		note: "",
		owner: { id: "1".repeat(24), image: null, name: "Buyer", steamId: BUYER },
		status: "open",
		tradeOfferUrl: offerLink(BUYER),
		wants: [
			{
				item: { ...key("4"), price: price(600, "shop") },
				kind: "item",
				quantity: 65,
			},
		],
	};
	const sides = tf2Sides(listing);

	test("an item shows its price, several of one the price of each, a side its total", () => {
		const { lines, total } = sideView(sides.has);
		expect(lines.map((line) => line.price)).toEqual(["65 keys", "1 ref each"]);
		expect(total).toBe("65.03 keys");
	});

	test("copies of one name at another price, or without one, are lines of their own", () => {
		const { has } = tf2Sides({
			...listing,
			haves: [
				{ ...scattergun("2"), price: price(9, "listings") },
				{ ...scattergun("3"), price: price(90, "listings") },
				{ ...scattergun("4"), price: price(9, "listings") },
				scattergun("5"),
			],
		});
		const { lines, total } = sideView(has);
		expect(lines.map((line) => [line.quantity, line.price])).toEqual([
			[2, "1 ref each"],
			[1, "10 ref"],
			[1, ""],
		]);
		expect(total).toBe("12 ref or more");
	});

	test("keys are a price themselves", () => {
		expect(sideView(sides.wants)).toMatchObject({ total: "" });
		expect(sideText(sides.wants, 24)).toBe("65 keys");
	});

	test("a short side keeps its price when the names are cut", () => {
		const text = sideText(sides.has, 30);
		expect(text.length).toBeLessThanOrEqual(30);
		expect(text.endsWith("... (65.03 keys)")).toBe(true);
	});

	test("a cut text never ends in half an emoji", () => {
		const { wants } = tf2Sides({
			...listing,
			wants: [{ kind: "offers", text: "😀".repeat(40) }],
		});
		expect(sideText(wants, 20)).toBe(`${"😀".repeat(8)}...`);
		expect(sideText(wants, 21)).toBe(`${"😀".repeat(9)}...`);
	});
});

// The Outpost of the game API (#1372, #1379): `GET /api/game/v1/outpost` for
// the `!outpost` menu, `!trade` and the Titan+ trade ads, and
// `GET /api/game/v1/outpost/:kind/:id` for one listing in full.
//   bun test apps/server/src/services/game/outpost/outpost.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type { ItemPrice } from "@hype/contracts/tf2-trading/item-price";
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

import type { App } from "../../../app";
import { invalidateStoreCatalog } from "../../inventory/catalog-cache";
import { createPost } from "../../market/trade-post-write";
import { setTradingDeps } from "../../tf2/trading/live-deps";
import {
	createTestBoard,
	key,
	offerLink,
	scattergun,
	unusualCaptain,
} from "../../tf2/trading/testing/board";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { sideText, sideView, tf2Sides } from "./side";

const SELLER = "76561198000000411";
const BUYER = "76561198000000412";
/** Has listings, but plays on no server. */
const AWAY = "76561198000000413";
const MINUTE_MS = 60_000;

let app: App;

beforeAll(async () => {
	app = await setupGameTests([
		"TradePost",
		"InventoryItem",
		"StoreItem",
		"Tf2TradePost",
	]);
	setTradingDeps(createTestBoard().deps);
}, 120_000);

afterAll(() => {
	setTradingDeps(null);
});

beforeEach(async () => {
	await clearGameDb();
	invalidateStoreCatalog();
});

async function profileOf(steamId: string) {
	const profile = await ProfileModel.findOne({ steamId }).lean();
	if (!profile) {
		throw new Error(`the sim did not create the profile of ${steamId}`);
	}
	return profile;
}

/**
 * A server with two players; AWAY was there before them and left. Never three
 * at once: a server that reported no player count may open two sessions, and
 * the third start would only be retried (../core/presence-admission.ts).
 */
async function serverWithPlayers(): Promise<SimServer> {
	const sim = await createSimServer(app);
	sim.connect(AWAY, "Away");
	await sim.flush();
	sim.disconnect(AWAY);
	await sim.flush();
	sim.connect(SELLER, "Seller");
	sim.connect(BUYER, "Buyer");
	await sim.flush();
	return sim;
}

/** A titan post: an Unusual Team Captain for 2 gems or offers. */
async function titanPost(steamId: string, minutesAgo: number) {
	const { userId } = await profileOf(steamId);
	const hat = await StoreItemModel.create({
		name: "Team Captain",
		price: 1000,
		quality: "Unusual",
	});
	const row = await InventoryItemModel.create({
		itemId: hat._id,
		steamId,
		userId,
	});
	const post = await createPost(
		{ name: "Seller", steamId, userId },
		{
			allowOffers: true,
			hasCredits: 0,
			hasGems: 0,
			hasItems: [String(row._id)],
			notes: "",
			wants: [{ amount: 2, kind: "gems" }, { kind: "offers" }],
		}
	);
	await TradePostModel.updateOne(
		{ _id: post.id },
		{ $set: { bumpedAt: new Date(Date.now() - minutesAgo * MINUTE_MS) } }
	);
	return { code: post.code, id: post.id, itemId: row._id };
}

/** A TF2 listing: a Burning Flames Team Captain and two Scatterguns for keys. */
async function tf2Listing(steamId: string, minutesAgo: number) {
	const { userId } = await profileOf(steamId);
	const listing = await Tf2ListingModel.create({
		bumpedAt: new Date(Date.now() - minutesAgo * MINUTE_MS),
		haves: [unusualCaptain("1"), scattergun("2"), scattergun("3")],
		note: "",
		ownerId: userId,
		ownerSteamId: steamId,
		tradeOfferUrl: offerLink(steamId),
		wants: [
			{ item: key("4"), kind: "item", quantity: 65 },
			{ kind: "offers", text: "any  unusual" },
		],
	});
	return String(listing._id);
}

async function list(sim: SimServer, query = ""): Promise<OutpostListResponse> {
	const res = await sim.request("GET", `/outpost${query}`);
	expect(res.status).toBe(200);
	return OutpostListResponse.parse(await res.json());
}

const idsOf = ({ items }: OutpostListResponse): string[] =>
	items.map((item) => item.id);

describe("GET /outpost", () => {
	test("both kinds in one list, latest bump first, page by page", async () => {
		const sim = await serverWithPlayers();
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
		const sim = await serverWithPlayers();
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
			link: `/market?tab=tf2&trade=${tf2}`,
			steamOfferUrl: offerLink(BUYER),
			trader: { steamId: BUYER },
		});
		expect(items[1]?.has).toContain("Burning Flames Team Captain");
		expect(items[1]?.wants).toContain("any unusual");
	});

	test("filters: kind, one trader, players on this server", async () => {
		const sim = await serverWithPlayers();
		const titan = await titanPost(SELLER, 5);
		const tf2 = await tf2Listing(BUYER, 10);
		const away = await tf2Listing(AWAY, 1);
		expect(idsOf(await list(sim, "?kind=titan"))).toEqual([titan.id]);
		expect(idsOf(await list(sim, "?kind=tf2"))).toEqual([away, tf2]);
		expect(idsOf(await list(sim, `?trader=${BUYER}`))).toEqual([tf2]);
		expect(idsOf(await list(sim, "?here=1"))).toEqual([titan.id, tf2]);
		expect(idsOf(await list(sim, `?here=1&trader=${AWAY}`))).toEqual([]);
	});

	test("closed, hidden and sold out listings are left out", async () => {
		const sim = await serverWithPlayers();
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

	test("needs a game server token, a real cursor and a SteamID64", async () => {
		const sim = await createSimServer(app);
		expect((await app.request("/api/game/v1/outpost")).status).toBe(401);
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
		const sim = await serverWithPlayers();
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
		const sim = await serverWithPlayers();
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
	const sides = tf2Sides({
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
	});

	test("an item shows its price, several of one the price of each, a side its total", () => {
		const { lines, total } = sideView(sides.has);
		expect(lines.map((line) => line.price)).toEqual(["65 keys", "1 ref each"]);
		expect(total).toBe("65.03 keys");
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
});

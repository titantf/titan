// The wishlist over HTTP (#4987): who may see a list, old hearts that stay
// private, the limit, the order and the notes, a section of the book, the
// friends in the gift shop, and gifts that are paid once.
import { beforeEach, describe, expect, test } from "bun:test";
import {
	type BookGaps,
	bookGapsSchema,
	friendWishlistsSchema,
	type OwnWishlist,
	ownWishlistSchema,
	type PlayerWishlist,
	playerWishlistSchema,
	WISHLIST_MAX,
	type WishIds,
} from "@hype/contracts/wishlist";
import {
	BlockModel,
	CollectionSlotModel,
	FollowModel,
	InventoryItemModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	StoreFavouriteModel,
} from "@hype/db";

import {
	ledgerOf,
	makeItem,
	makeUser,
	type Oid,
	profileOf,
	setupTestDb,
	testDbUrl,
} from "../../services/commerce/test-helpers";
import { invalidateStoreCatalog } from "../../services/inventory/catalog-cache";
import { clearCache } from "../../services/stats/cache";

// The server modules connect to DATABASE_URL on import.
process.env.DATABASE_URL = testDbUrl("wishlist");
process.env.JOBS_ENABLED = "false";
const { call, errorCode, json } = await import("./hub-test-app");

setupTestDb("wishlist");

const PRICE = 500;
let hat = "";
let coat = "";

/** Items made just now are in the catalog of the next request. */
function freshCatalog() {
	clearCache("items:catalog");
	invalidateStoreCatalog();
}

beforeEach(async () => {
	hat = await makeItem({ name: "Wished Hat", price: PRICE });
	coat = await makeItem({ name: "Wished Coat", price: PRICE });
	freshCatalog();
});

const steamIdOf = async (user: Oid) => String((await profileOf(user))?.steamId);
const add = (as: Oid, id: string) =>
	call("PUT", `/wishlist/items/${id}`, { as });
const own = async (as: Oid) =>
	json<OwnWishlist>(await call("GET", "/wishlist", { as }));
const idsOf = async (as: Oid) =>
	(await json<WishIds>(await call("GET", "/wishlist/ids", { as }))).ids;
const see = async (owner: Oid, as: Oid | null) =>
	call("GET", `/wishlist/players/${await steamIdOf(owner)}`, { as });
const statusFor = async (owner: Oid, as: Oid | null) =>
	(await see(owner, as)).status;
const audience = (user: Oid, wishlist: string) =>
	ProfileModel.updateOne(
		{ userId: user },
		{ $set: { "settings.wishlist": wishlist } }
	);
const befriend = (a: Oid, b: Oid) =>
	FollowModel.create([
		{ followeeId: a, followerId: b },
		{ followeeId: b, followerId: a },
	]);
const gift = async (
	owner: Oid,
	as: Oid,
	itemId: string,
	{ key, price = PRICE }: { key?: string; price?: number } = {}
) =>
	call("POST", `/wishlist/players/${await steamIdOf(owner)}/gifts`, {
		as,
		body: { currency: "credits", expectedPrice: price, itemId },
		...(key ? { key } : {}),
	});
const copy = async (user: Oid, itemId: string) =>
	InventoryItemModel.create({
		itemId,
		steamId: await steamIdOf(user),
		userId: user,
	});
const copiesOf = (user: Oid, itemId: string) =>
	InventoryItemModel.countDocuments({ itemId, userId: user });

describe("who sees a wishlist", () => {
	test("friends, everyone or only the player, and never a blocked one", async () => {
		const [ana, friend, stranger, blocked] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser(),
			makeUser(),
		]);
		await befriend(ana, friend);
		await BlockModel.create({ blockedId: blocked, blockerId: ana });
		await add(ana, hat);

		// A new list is for friends.
		expect(await statusFor(ana, ana)).toBe(200);
		expect(await statusFor(ana, friend)).toBe(200);
		const refused = await see(ana, stranger);
		expect(refused.status).toBe(403);
		expect(await refused.text()).not.toContain("Wished Hat");
		expect(await statusFor(ana, null)).toBe(403);
		expect(await statusFor(ana, blocked)).toBe(403);

		await audience(ana, "everyone");
		expect(await statusFor(ana, stranger)).toBe(200);
		expect(await statusFor(ana, null)).toBe(200);
		expect(await statusFor(ana, blocked)).toBe(403);

		await audience(ana, "private");
		expect(await statusFor(ana, friend)).toBe(403);
		expect(await statusFor(ana, ana)).toBe(200);

		await audience(ana, "everyone");
		await ProfileModel.updateOne(
			{ userId: ana },
			{ $set: { "settings.privateProfile": true } }
		);
		expect(await statusFor(ana, friend)).toBe(403);
		expect(await statusFor(ana, null)).toBe(403);
	});

	test("old hearts are on the list, and nobody else sees them unasked", async () => {
		const [ana, friend] = await Promise.all([makeUser(), makeUser()]);
		await befriend(ana, friend);
		await StoreFavouriteModel.create({ itemId: hat, userId: ana });

		const list = ownWishlistSchema.parse(await own(ana));
		expect(list).toMatchObject({ ask: true, audience: "private" });
		expect(list.items.map((wish) => wish.item.id)).toEqual([hat]);
		expect(await statusFor(ana, friend)).toBe(403);

		// A new item does not open the old list.
		await add(ana, coat);
		expect(await own(ana)).toMatchObject({ ask: true, audience: "private" });
		expect(await statusFor(ana, friend)).toBe(403);
	});

	test("a list that starts now is for friends and asks nothing", async () => {
		const ana = await makeUser();
		expect(await own(ana)).toMatchObject({ ask: false, audience: "friends" });
		await add(ana, hat);
		expect(await own(ana)).toMatchObject({ ask: false, audience: "friends" });
	});

	test("a guest has no list of their own", async () => {
		expect((await call("GET", "/wishlist")).status).toBe(401);
		expect((await call("GET", "/wishlist/friends")).status).toBe(401);
		expect((await call("PUT", `/wishlist/items/${hat}`)).status).toBe(401);
	});
});

describe("the list", () => {
	test("an item is on it once, however often it is added", async () => {
		const ana = await makeUser();
		const all = await Promise.all([1, 2, 3, 4].map(() => add(ana, hat)));
		expect(all.map((res) => res.status)).toEqual([200, 200, 200, 200]);
		expect(await idsOf(ana)).toEqual([hat]);
		await call("DELETE", `/wishlist/items/${hat}`, { as: ana });
		const again = await call("DELETE", `/wishlist/items/${hat}`, { as: ana });
		expect(again.status).toBe(200);
		expect(await idsOf(ana)).toEqual([]);
	});

	test("an item the shop does not sell can be wished for", async () => {
		const ana = await makeUser();
		const drop = await makeItem({ name: "Only A Drop", price: 0 });
		freshCatalog();
		expect((await add(ana, drop)).status).toBe(200);
		const [wish] = (await own(ana)).items;
		expect(wish).toMatchObject({ item: { id: drop }, shop: null });

		const unknown = await add(ana, String(new mongoose.Types.ObjectId()));
		expect(unknown.status).toBe(404);
		expect(await errorCode(unknown)).toBe("ITEM_NOT_FOUND");
	});

	test("it keeps the player's order, and a new item goes on top", async () => {
		const ana = await makeUser();
		const boots = await makeItem({ name: "Wished Boots" });
		freshCatalog();
		await add(ana, hat);
		await add(ana, coat);
		const saved = await call("PUT", "/wishlist/order", {
			as: ana,
			body: { itemIds: [hat, coat] },
		});
		expect((await json<WishIds>(saved)).ids).toEqual([hat, coat]);
		await add(ana, boots);
		expect(await idsOf(ana)).toEqual([boots, hat, coat]);
	});

	test("a note is saved, taken off, and refused for an item that left", async () => {
		const ana = await makeUser();
		await add(ana, hat);
		const note = (id: string, text: string) =>
			call("PATCH", `/wishlist/items/${id}`, { as: ana, body: { note: text } });
		expect((await note(hat, "any level")).status).toBe(200);
		expect((await own(ana)).items[0]?.note).toBe("any level");
		await note(hat, "");
		expect((await own(ana)).items[0]?.note).toBe("");
		const gone = await note(coat, "any level");
		expect(gone.status).toBe(404);
		expect(await errorCode(gone)).toBe("WISH_NOT_FOUND");
	});

	test("it holds no more than the limit", async () => {
		const ana = await makeUser();
		await StoreFavouriteModel.insertMany(
			Array.from({ length: WISHLIST_MAX }, () => ({
				itemId: new mongoose.Types.ObjectId(),
				userId: ana,
			}))
		);
		const full = await add(ana, hat);
		expect(full.status).toBe(409);
		expect(await errorCode(full)).toBe("WISHLIST_FULL");
	});

	test("a section of the book adds only what is missing", async () => {
		const ana = await makeUser();
		const [inBook, inBag, first, second] = await Promise.all(
			["A", "B", "C", "D"].map((name) =>
				makeItem({ name: `Emote ${name}`, type: "Emote" })
			)
		);
		freshCatalog();
		await CollectionSlotModel.create({
			itemId: String(inBook),
			steamId: await steamIdOf(ana),
			userId: ana,
		});
		await copy(ana, String(inBag));
		const press = async () =>
			json(await call("PUT", "/wishlist/sections/type-emote", { as: ana }));
		expect(await press()).toEqual({ added: 2, left: 0 });
		expect(await press()).toEqual({ added: 0, left: 0 });
		expect(await idsOf(ana)).toEqual([String(first), String(second)]);
		const marks = (await own(ana)).items.map((wish) => wish.fillsBook);
		expect(marks).toEqual([true, true]);

		const none = await call("PUT", "/wishlist/sections/nope", { as: ana });
		expect(none.status).toBe(404);
	});
});

describe("a friend's wishlist", () => {
	test("it says which spare copies the viewer can give", async () => {
		const [ana, ben] = await Promise.all([
			makeUser({}, { settings: { tradeOffersTitan: "friends" } }),
			makeUser(),
		]);
		await befriend(ana, ben);
		await add(ana, hat);
		await add(ana, coat);
		await copy(ben, hat);
		await copy(ben, hat);
		const kept = await copy(ben, coat);
		await InventoryItemModel.updateOne(
			{ _id: kept._id },
			{ $set: { favourite: true } }
		);

		const read = async () =>
			playerWishlistSchema.parse(
				await json<PlayerWishlist>(await see(ana, ben))
			);
		const mineOf = (from: PlayerWishlist, id: string) =>
			from.items.find((wish) => wish.item.id === id)?.mine;
		const list = await read();
		expect(mineOf(list, hat)).toMatchObject({
			canGive: true,
			canTrade: true,
			spare: 2,
		});
		// A favourite stays with its player.
		expect(mineOf(list, coat)).toBeNull();

		// Nobody is shown a button the offer would refuse.
		await ProfileModel.updateOne(
			{ userId: ana },
			{ $set: { "settings.tradeOffersTitan": "private" } }
		);
		expect(mineOf(await read(), hat)).toBeNull();
	});

	test("the gift shop lists the friends with an open list, birthdays first", async () => {
		const now = new Date();
		const [me, ana, ben, shy, empty] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser(
				{},
				{ birthday: { day: now.getUTCDate(), month: now.getUTCMonth() + 1 } }
			),
			makeUser(),
			makeUser(),
		]);
		await Promise.all([ana, ben, shy, empty].map((one) => befriend(me, one)));
		await add(ben, hat);
		await add(ana, hat);
		await add(ana, coat);
		await add(shy, hat);
		await audience(shy, "private");

		const { friends } = friendWishlistsSchema.parse(
			await json(await call("GET", "/wishlist/friends", { as: me }))
		);
		expect(friends.map((friend) => friend.player.steamId)).toEqual([
			await steamIdOf(ben),
			await steamIdOf(ana),
		]);
		expect(friends[0]?.birthday?.today).toBe(true);
		expect(friends[1]).toMatchObject({ birthday: null, canGive: 0, count: 2 });
	});
});

describe("a friend's collection book", () => {
	const emote = (name: string) =>
		makeItem({ name: `Emote ${name}`, price: PRICE, type: "Emote" });
	const gapsOf = async (owner: Oid, as: Oid) =>
		bookGapsSchema.parse(
			await json<BookGaps>(
				await call("GET", `/wishlist/players/${await steamIdOf(owner)}/gaps`, {
					as,
				})
			)
		).gaps;

	test("spare copies come first, for friends and an open book only", async () => {
		const [ana, ben, stranger] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser(),
		]);
		await befriend(ana, ben);
		const [sold, spare, has] = [
			await emote("A"),
			await emote("B"),
			await emote("C"),
		];
		freshCatalog();
		await copy(ben, spare);
		await copy(ben, has);
		await copy(ana, has);

		const gaps = await gapsOf(ana, ben);
		expect(gaps[0]).toMatchObject({
			itemId: spare,
			mine: { canGive: true, canTrade: false, spare: 1 },
		});
		const ids = gaps.map((gap) => gap.itemId);
		expect(ids).toContain(sold);
		expect(ids).not.toContain(has);
		expect(await gapsOf(ana, stranger)).toEqual([]);
		await ProfileModel.updateOne(
			{ userId: ana },
			{ $set: { "settings.privateInventory": true } }
		);
		expect(await gapsOf(ana, ben)).toEqual([]);
	});

	test("of two friends who fill the same place one pays", async () => {
		const [ana, ben, cas] = await Promise.all([
			makeUser(),
			makeUser({ credits: 2000 }),
			makeUser({ credits: 2000 }),
		]);
		await befriend(ana, ben);
		await befriend(ana, cas);
		const sold = await emote("D");
		freshCatalog();
		const both = await Promise.all([
			gift(ana, ben, sold),
			gift(ana, cas, sold),
		]);
		expect(both.map((res) => res.status).sort()).toEqual([200, 409]);
		const left = await Promise.all([profileOf(ben), profileOf(cas)]);
		const credits = left.reduce((sum, one) => sum + (one?.credits ?? 0), 0);
		expect(credits).toBe(4000 - PRICE);
		expect(await copiesOf(ana, sold)).toBe(1);
		// Too late is told the same way, before anything is paid.
		expect(await errorCode(await gift(ana, ben, sold))).toBe("WISH_GONE");
		const notice = await NotificationModel.findOne({
			recipientId: ana,
			type: "shop.gift.item",
		}).lean();
		expect(notice?.message).toContain("collection book");
	});
});

describe("a gift from a wishlist", () => {
	test("one press pays once, delivers, and takes the item off the list", async () => {
		const [ana, ben] = await Promise.all([
			makeUser(),
			makeUser({ credits: 2000 }),
		]);
		await befriend(ana, ben);
		await add(ana, hat);
		const key = crypto.randomUUID();
		const first = await gift(ana, ben, hat, { key });
		expect(first.status).toBe(200);
		const again = await gift(ana, ben, hat, { key });
		expect(again.status).toBe(200);

		expect((await profileOf(ben))?.credits).toBe(2000 - PRICE);
		expect(await ledgerOf(ben, "shop.gift.item")).toHaveLength(1);
		expect(await copiesOf(ana, hat)).toBe(1);
		expect(await idsOf(ana)).toEqual([]);
		const notices = await NotificationModel.find({
			recipientId: ana,
			type: "shop.gift.item",
		}).lean();
		expect(notices).toHaveLength(1);
		expect(notices[0]?.message).toContain("Wished Hat from your wishlist.");
	});

	test("of two friends at the same moment one pays", async () => {
		const [ana, ben, cas] = await Promise.all([
			makeUser(),
			makeUser({ credits: 2000 }),
			makeUser({ credits: 2000 }),
		]);
		await befriend(ana, ben);
		await befriend(ana, cas);
		await add(ana, hat);
		const both = await Promise.all([gift(ana, ben, hat), gift(ana, cas, hat)]);
		expect(both.map((res) => res.status).sort()).toEqual([200, 409]);
		const late = both.find((res) => res.status === 409);
		expect(late && (await errorCode(late))).toBe("WISH_GONE");
		const left = await Promise.all([profileOf(ben), profileOf(cas)]);
		const credits = left.reduce((sum, one) => sum + (one?.credits ?? 0), 0);
		expect(credits).toBe(4000 - PRICE);
		expect(await copiesOf(ana, hat)).toBe(1);
	});

	test("nothing is charged for a wrong price, a hidden list or the own one", async () => {
		const [ana, ben, stranger] = await Promise.all([
			makeUser({ credits: 2000 }),
			makeUser({ credits: 2000 }),
			makeUser({ credits: 2000 }),
		]);
		await befriend(ana, ben);
		await add(ana, hat);
		const cheap = await gift(ana, ben, hat, { price: PRICE - 1 });
		expect(cheap.status).toBe(409);
		expect(await errorCode(cheap)).toBe("PRICE_CHANGED");
		expect((await gift(ana, stranger, hat)).status).toBe(403);
		expect(await errorCode(await gift(ana, ana, hat))).toBe("OWN_WISHLIST");
		for (const user of [ana, ben, stranger]) {
			// biome-ignore lint/performance/noAwaitInLoops: three players
			expect((await profileOf(user))?.credits).toBe(2000);
		}
		expect(await idsOf(ana)).toEqual([hat]);
	});

	test("an item the shop does not sell cannot be bought", async () => {
		const [ana, ben] = await Promise.all([
			makeUser(),
			makeUser({ credits: 2000 }),
		]);
		await befriend(ana, ben);
		const drop = await makeItem({ name: "Never Sold", price: 0 });
		freshCatalog();
		await add(ana, drop);
		const res = await gift(ana, ben, drop, { price: 0 });
		expect(res.status).toBe(400);
		expect(await errorCode(res)).toBe("NOT_PURCHASABLE");
	});
});

// Wishlist news in the bell (#4987) against the local replica set (throwaway
// db): what counts as news, who hears of it, and that nobody hears twice.
// Run: cd apps/server && bun test src/services/wishlist/notices.test.ts
import { beforeEach, describe, expect, test } from "bun:test";
import {
	mongoose,
	NotificationModel,
	ProfileModel,
	StoreFavouriteModel,
	StoreItemModel,
	WishlistShopStateModel,
} from "@hype/db";

import {
	makeItem,
	makeUser,
	type Oid,
	profileOf,
	setupTestDb,
} from "../commerce/test-helpers";
import { type ShopNews, wishNoticeText } from "./notice-text";
import { ACTIVE_MS, OUT_MS, runWishNotices } from "./notices";

setupTestDb("wish-notices");

const START = new Date();
const at = (ms: number) => new Date(START.getTime() + ms);
const HOUR = 60 * 60_000;

const player = (notificationPrefs: Record<string, boolean> = {}) =>
	makeUser({}, { lastSeenWebAt: new Date(), notificationPrefs });

/** On the list long enough to hear about it. */
const wish = (userId: Oid, ...itemIds: string[]) =>
	StoreFavouriteModel.collection.insertMany(
		itemIds.map((id) => ({
			createdAt: at(-HOUR),
			itemId: new mongoose.Types.ObjectId(id),
			userId,
		}))
	);
const change = (id: string, fields: Record<string, unknown>) =>
	StoreItemModel.updateOne({ _id: id }, { $set: fields });
const notices = () =>
	NotificationModel.find({}, { _id: 0, message: 1, title: 1, type: 1 }).lean<
		{ message: string; title: string; type: string }[]
	>();

beforeEach(async () => {
	await Promise.all([
		NotificationModel.deleteMany({}),
		ProfileModel.deleteMany({}),
		StoreFavouriteModel.deleteMany({}),
		StoreItemModel.deleteMany({}),
		WishlistShopStateModel.deleteMany({}),
	]);
});

describe("an item goes on sale", () => {
	test("is told once, and never about a sale that was there", async () => {
		const user = await player();
		const hat = await makeItem({ name: "Hat", price: 1000 });
		const coat = await makeItem({ name: "Coat", price: 1000, sale: 0.5 });
		await wish(user, hat, coat);
		expect(await runWishNotices(START)).toEqual({
			items: 0,
			told: 0,
			watched: 2,
		});

		await change(hat, { sale: 0.2 });
		expect((await runWishNotices(at(HOUR))).told).toBe(1);
		expect((await runWishNotices(at(HOUR))).told).toBe(0);
		expect(await notices()).toEqual([
			{
				message: "Hat is 20% off: $8.00 instead of $10.00.",
				title: "Wishlist item on sale",
				type: "wishlist.sale",
			},
		]);
	});

	test("two runs at the same moment tell it once", async () => {
		const user = await player();
		const hat = await makeItem({ price: 1000 });
		await wish(user, hat);
		await runWishNotices(START);
		await change(hat, { sale: 0.2 });
		await Promise.all([runWishNotices(at(HOUR)), runWishNotices(at(HOUR))]);
		expect(await notices()).toHaveLength(1);
	});

	test("off and on again within a day is not news", async () => {
		const user = await player();
		const hat = await makeItem({ price: 1000 });
		await wish(user, hat);
		await runWishNotices(START);
		await change(hat, { sale: 0.2 });
		await runWishNotices(at(HOUR));
		await change(hat, { sale: 0 });
		await runWishNotices(at(2 * HOUR));
		await change(hat, { sale: 0.2 });
		await runWishNotices(at(3 * HOUR));
		expect(await notices()).toHaveLength(1);
	});

	test("several items are one notification that opens the wishlist", async () => {
		const user = await player();
		const items = await Promise.all(
			["Hat", "Coat", "Trail"].map((name) => makeItem({ name, price: 1000 }))
		);
		await wish(user, ...items);
		await runWishNotices(START);
		await StoreItemModel.updateMany({}, { $set: { sale: 0.2 } });
		await runWishNotices(at(HOUR));
		const [row, ...others] = await NotificationModel.find({}).lean();
		expect(others).toEqual([]);
		expect(row?.title).toBe("3 wishlist items on sale");
		expect(row?.payload).toEqual({
			href: `/u/${(await profileOf(user))?.steamId}/wishlist`,
		});
	});
});

describe("the shop sells an item again", () => {
	const retire = (id: string) => change(id, { retiredAt: new Date() });

	test("after a day out it is news, after an hour it is not", async () => {
		const user = await player();
		const hat = await makeItem({ name: "Hat", price: 1000 });
		await wish(user, hat);
		await runWishNotices(START);
		await retire(hat);
		await runWishNotices(at(HOUR));
		await change(hat, { retiredAt: null });
		await runWishNotices(at(2 * HOUR));
		expect(await notices()).toEqual([]);

		await retire(hat);
		await runWishNotices(at(3 * HOUR));
		await change(hat, { retiredAt: null });
		await runWishNotices(at(3 * HOUR + OUT_MS));
		expect(await notices()).toEqual([
			{
				message: "The shop sells Hat now for $10.00.",
				title: "Wishlist item in the shop",
				type: "wishlist.back",
			},
		]);
	});

	test("back with a sale goes by the switch that is on", async () => {
		const both = await player();
		const saleOnly = await player({ wishlistBack: false });
		const neither = await player({ wishlistBack: false, wishlistSale: false });
		const hat = await makeItem({ name: "Hat", price: 1000 });
		await retire(hat);
		await Promise.all([both, saleOnly, neither].map((user) => wish(user, hat)));
		await runWishNotices(START);
		await change(hat, { retiredAt: null, sale: 0.2 });
		await runWishNotices(at(OUT_MS));
		const typeFor = async (recipientId: Oid) =>
			(await NotificationModel.find({ recipientId }).lean()).map(
				(row) => row.type
			);
		expect(await typeFor(both)).toEqual(["wishlist.back"]);
		expect(await typeFor(saleOnly)).toEqual(["wishlist.sale"]);
		expect(await typeFor(neither)).toEqual([]);
	});
});

test("who switched it off, stays away or just added the item is not told", async () => {
	const off = await player({ wishlistSale: false });
	const away = await makeUser(
		{},
		{ lastSeenWebAt: new Date(Date.now() - ACTIVE_MS - HOUR) }
	);
	const fresh = await player();
	const hat = await makeItem({ price: 1000 });
	await wish(off, hat);
	await wish(away, hat);
	await StoreFavouriteModel.create({ itemId: hat, userId: fresh });
	await runWishNotices(START);
	await change(hat, { sale: 0.2 });
	expect(await runWishNotices(at(60_000))).toEqual({
		items: 1,
		told: 0,
		watched: 1,
	});
});

test("the words of each notification", () => {
	const item = (name: string, fields: Partial<ShopNews> = {}): ShopNews => ({
		id: name,
		inCredits: true,
		name,
		price: 1000,
		sale: 0,
		salePrice: 1000,
		...fields,
	});
	const hat = item("Hat");
	expect(
		wishNoticeText("back", [item("Hat", { sale: 0.2, salePrice: 800 })]).message
	).toBe("The shop sells Hat now for $8.00, 20% off.");
	expect(
		wishNoticeText("back", [item("Hat", { inCredits: false })]).message
	).toBe("The shop sells Hat now.");
	expect(wishNoticeText("back", [hat, item("Coat")])).toEqual({
		message: "Hat and Coat.",
		title: "2 wishlist items in the shop",
	});
	expect(
		wishNoticeText("sale", [hat, item("Coat"), item("Trail")]).message
	).toBe("Hat, Coat and 1 more.");
});

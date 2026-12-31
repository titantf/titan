// Buying a bundle (#1850): the whole set in one step, what the player has
// comes off, a retry or a second tab never charges twice, and a piece traded
// away can be bought back for its share.
import { beforeEach, describe, expect, test } from "bun:test";
import {
	findFlairItem,
	flairShopCents,
	THEME_FLAIR,
	themeBundleCents,
	themeSetIds,
} from "@hype/contracts/flair-catalog";
import {
	InventoryItemModel,
	ShopBundleModel,
	ShopPurchaseModel,
	StoreItemModel,
} from "@hype/db";

import { equipFlairSet, getMyFlair } from "../flair/flair";
import { grantItems } from "../inventory/items";
import { ensureSiteItems, siteStoreItems } from "../inventory/site-items";
import { getOrCreateSecret } from "../market/trade-partner";
import { acceptOffer, sendOffer } from "../market/trades";
import { clearCache } from "../stats/cache";
import {
	bundlesOfItem,
	buyBundle,
	getBundle,
	listBundles,
	myBundle,
} from "./bundles";
import {
	ledgerOf,
	makeItem,
	makeUser,
	type Oid,
	profileOf,
	race,
	setupTestDb,
} from "./test-helpers";
import { ensureThemeBundles } from "./theme-bundles";

setupTestDb("bundles");

const THEME = "theme-titan";
const SET = themeSetIds(THEME);
const QUALITY = findFlairItem(THEME)?.quality ?? "Legendary";
const PRICE = themeBundleCents(QUALITY);
const ALONE = flairShopCents(QUALITY);
const SHARE = PRICE / SET.length;
const key = () => crypto.randomUUID();

async function player(credits = PRICE) {
	const userId = await makeUser({ credits });
	const profile = await profileOf(userId);
	return {
		name: profile?.name ?? "",
		steamId: profile?.steamId ?? "",
		userId,
	};
}

const creditsOf = async (userId: Oid) =>
	(await profileOf(userId))?.credits ?? 0;

const itemOf = async (id: string) =>
	String((await siteStoreItems("flair", [id])).get(id));

const copiesOf = (userId: Oid) => InventoryItemModel.find({ userId }).lean();

beforeEach(async () => {
	await ensureSiteItems();
	await ensureThemeBundles();
	clearCache();
});

describe("the shop", () => {
	test("has one bundle per theme, made once, with its set and saving", async () => {
		expect(await ensureThemeBundles()).toBe(0);
		const bundles = await listBundles();
		expect(bundles.map(({ theme }) => theme)).toEqual(
			THEME_FLAIR.map(({ id }) => id)
		);
		const bundle = await getBundle(THEME);
		expect(bundle).toMatchObject({
			fullPrice: ALONE * SET.length,
			price: PRICE,
			slug: THEME,
		});
		expect(bundle.price).toBeLessThan(bundle.fullPrice);
		expect(bundle.items).toHaveLength(SET.length);
	});

	test("every piece knows its bundle", async () => {
		for (const id of SET) {
			// biome-ignore lint/performance/noAwaitInLoops: a few reads
			const links = await bundlesOfItem(await itemOf(id));
			expect(links.map(({ slug }) => slug)).toEqual([THEME]);
		}
		expect(await bundlesOfItem(await itemOf("hat-party"))).toEqual([]);
	});

	test("a bundle that is off, or holds an item no longer sold, is not there", async () => {
		const gone = { code: "BUNDLE_NOT_FOUND", status: 404 };
		await expect(getBundle("nope")).rejects.toMatchObject(gone);
		const buyer = await player();
		await ShopBundleModel.updateOne({ slug: THEME }, { active: false });
		await expect(buyBundle(buyer.userId, THEME, key())).rejects.toMatchObject(
			gone
		);
		await ShopBundleModel.updateOne({ slug: THEME }, { active: true });
		const frame = { _id: await itemOf("frame-theme-titan") };
		const before = await StoreItemModel.findOne(frame).lean();
		await StoreItemModel.updateOne(frame, { price: 0 });
		await expect(buyBundle(buyer.userId, THEME, key())).rejects.toMatchObject(
			gone
		);
		await StoreItemModel.updateOne(frame, { price: before?.price });
		expect(await creditsOf(buyer.userId)).toBe(PRICE);
		expect(await copiesOf(buyer.userId)).toHaveLength(0);
	});
});

describe("buying", () => {
	test("gives the full set for one price", async () => {
		const buyer = await player(PRICE + 5);
		expect(await myBundle(buyer, THEME)).toEqual({ owned: [], price: PRICE });
		const result = await buyBundle(buyer.userId, THEME, key(), PRICE);
		expect(result).toMatchObject({ replayed: false, total: PRICE });
		expect(result.items).toHaveLength(SET.length);
		expect(await creditsOf(buyer.userId)).toBe(5);
		const copies = await copiesOf(buyer.userId);
		expect(copies.map(({ paidPrice }) => paidPrice)).toEqual(
			SET.map(() => SHARE)
		);
		expect((await getMyFlair(buyer.steamId)).owned.sort()).toEqual(
			[...SET].sort()
		);
		expect(await ledgerOf(buyer.userId, "shop.bundle")).toHaveLength(1);
		expect(await myBundle(buyer, THEME)).toMatchObject({ price: 0 });
		await expect(buyBundle(buyer.userId, THEME, key())).rejects.toMatchObject({
			code: "BUNDLE_OWNED",
			status: 409,
		});
	});

	test("takes off what the player has, and does not give it twice", async () => {
		const buyer = await player();
		const owned = ["frame-theme-titan", "banner-theme-titan"];
		for (const id of owned) {
			// biome-ignore lint/performance/noAwaitInLoops: a few seed rows
			await grantItems(buyer, await itemOf(id), 1, undefined, {
				cause: { origin: "shop" },
			});
		}
		const mine = await myBundle(buyer, THEME);
		expect(mine.price).toBe(PRICE - 2 * SHARE);
		expect([...mine.owned].sort()).toEqual(
			(await Promise.all(owned.map(itemOf))).sort()
		);
		await buyBundle(buyer.userId, THEME, key(), mine.price);
		expect(await creditsOf(buyer.userId)).toBe(2 * SHARE);
		const copies = await copiesOf(buyer.userId);
		expect(copies).toHaveLength(SET.length);
		expect(new Set(copies.map(({ itemId }) => String(itemId))).size).toBe(
			SET.length
		);
	});

	test("a retry answers the first purchase", async () => {
		const buyer = await player(PRICE * 2);
		const requestId = key();
		const { failed, ok } = await race(4, () =>
			buyBundle(buyer.userId, THEME, requestId, PRICE)
		);
		expect(failed).toEqual([]);
		expect(ok.filter(({ replayed }) => !replayed)).toHaveLength(1);
		const again = await buyBundle(buyer.userId, THEME, requestId, PRICE);
		expect(again).toMatchObject({ replayed: true, total: PRICE });
		expect(await creditsOf(buyer.userId)).toBe(PRICE);
		expect(await copiesOf(buyer.userId)).toHaveLength(SET.length);
		expect(
			await ShopPurchaseModel.countDocuments({ userId: buyer.userId })
		).toBe(1);
	});

	test("two tabs at once: one purchase, one refusal", async () => {
		const buyer = await player(PRICE * 2);
		const { failed, ok } = await race(2, () =>
			buyBundle(buyer.userId, THEME, key())
		);
		expect(ok).toHaveLength(1);
		expect(failed).toHaveLength(1);
		expect(failed[0]).toMatchObject({ code: "BUNDLE_OWNED" });
		expect(await creditsOf(buyer.userId)).toBe(PRICE);
		expect(await copiesOf(buyer.userId)).toHaveLength(SET.length);
	});

	test("nothing is charged or given when the price rose or the credits are short", async () => {
		const buyer = await player(PRICE - 1);
		await expect(
			buyBundle(buyer.userId, THEME, key(), PRICE - 1)
		).rejects.toMatchObject({ code: "PRICE_CHANGED" });
		await expect(
			buyBundle(buyer.userId, THEME, key(), PRICE)
		).rejects.toBeInstanceOf(Error);
		expect(await creditsOf(buyer.userId)).toBe(PRICE - 1);
		expect(await copiesOf(buyer.userId)).toHaveLength(0);
	});

	test("other items than the page showed: refused, nothing charged, then sold (#5848)", async () => {
		const [hat, pen] = [await makeItem({ price: 500 }), await makeItem()];
		const slug = "changed-set";
		await ShopBundleModel.create({
			items: [
				{ itemId: hat, quantity: 2 },
				{ itemId: pen, quantity: 1 },
			],
			name: "Changed set",
			price: 1000,
			slug,
		});
		const buyer = await player(3000);
		const shownOf = ({ items }: Awaited<ReturnType<typeof getBundle>>) =>
			items.map(({ id, quantity }) => ({ itemId: id, quantity }));
		const shown = shownOf(await getBundle(slug));
		// The order of the items says nothing.
		await buyBundle(buyer.userId, slug, key(), 1000, [...shown].reverse());

		await ShopBundleModel.updateOne(
			{ slug },
			{ items: [{ itemId: hat, quantity: 1 }], price: 400 }
		);
		const now = await getBundle(slug);
		await expect(
			buyBundle(buyer.userId, slug, key(), 1000, shown)
		).rejects.toMatchObject({
			code: "BUNDLE_CHANGED",
			details: { bundle: now, mine: { owned: [], price: 400 } },
			status: 409,
		});
		expect(await creditsOf(buyer.userId)).toBe(2000);
		expect(await copiesOf(buyer.userId)).toHaveLength(3);

		// With what the refusal shows it is sold; an older page names no items.
		await buyBundle(buyer.userId, slug, key(), 400, shownOf(now));
		await buyBundle(buyer.userId, slug, key(), 400);
		expect(await creditsOf(buyer.userId)).toBe(1200);
		await ShopBundleModel.deleteOne({ slug });
	});

	test("a staff bundle of things to use up can be bought again", async () => {
		const itemId = await makeItem({ price: 500 });
		await ShopBundleModel.create({
			items: [{ itemId, quantity: 3 }],
			name: "Three hats",
			price: 1000,
			slug: "three-hats",
		});
		const buyer = await player(2000);
		await buyBundle(buyer.userId, "three-hats", key(), 1000);
		await buyBundle(buyer.userId, "three-hats", key(), 1000);
		expect(await creditsOf(buyer.userId)).toBe(0);
		expect(await copiesOf(buyer.userId)).toHaveLength(6);
		await ShopBundleModel.deleteOne({ slug: "three-hats" });
	});
});

test("one piece traded away leaves the rest, and costs its share again", async () => {
	const [seller, friend] = [await player(), await player(0)];
	await buyBundle(seller.userId, THEME, key());
	await equipFlairSet(seller.steamId, SET, true);
	const frame = await InventoryItemModel.findOne({
		itemId: await itemOf("frame-theme-titan"),
		userId: seller.userId,
	}).lean();
	const offer = await sendOffer(
		seller,
		{
			message: "",
			myCredits: 0,
			myGems: 0,
			myItems: [String(frame?._id)],
			partner: String(friend.userId),
			secret: await getOrCreateSecret(friend.userId),
			theirCredits: 0,
			theirGems: 0,
			theirItems: [],
		},
		key()
	);
	await acceptOffer(friend, offer.id);
	const { equipped, owned } = await getMyFlair(seller.steamId);
	expect(owned).toHaveLength(SET.length - 1);
	expect(equipped.frame).toBeUndefined();
	expect(equipped).toMatchObject({
		banner: "banner-theme-titan",
		theme: THEME,
	});
	expect((await getMyFlair(friend.steamId)).owned).toEqual([
		"frame-theme-titan",
	]);
	expect(await myBundle(seller, THEME)).toMatchObject({ price: SHARE });
	expect(await myBundle(friend, THEME)).toMatchObject({
		price: PRICE - SHARE,
	});
});

// The one-time grant (#1850): every theme copy from before its pieces were
// items gives whoever holds it the five pieces, once, and nobody loses by it.
import { beforeEach, describe, expect, test } from "bun:test";
import {
	findFlairItem,
	flairShopCents,
	themeBundleCents,
	themeSetIds,
} from "@hype/contracts/flair-catalog";
import {
	BirthdayGiftModel,
	InventoryItemModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	SecretSantaParcelModel,
	StoreItemModel,
	ThemePieceGrantModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import {
	makeUser,
	profileOf,
	race,
	setupTestDb,
} from "../commerce/test-helpers";
import { getMyFlair } from "../flair/flair";
import { buyListing, createListing } from "../market/listings";
import { getOrCreateSecret } from "../market/trade-partner";
import { acceptOffer, sendOffer } from "../market/trades";
import { unwrapFromParcel, wrapInParcel } from "./item-gateway-parcel";
import { grantItems, sellItem } from "./items";
import { ensureSiteItems, siteStoreItems } from "./site-items";
import { giveThemePieces, THEME_PIECES_ID } from "./theme-pieces";

setupTestDb("theme-pieces");

const THEME = "theme-titan";
const SET = themeSetIds(THEME);
const QUALITY = findFlairItem(THEME)?.quality ?? "Legendary";
const WHOLE = themeBundleCents(QUALITY);
const ALONE = flairShopCents(QUALITY);
const DAY_MS = 86_400_000;

type Player = Awaited<ReturnType<typeof player>>;

async function player(credits = 0) {
	const userId = await makeUser({ credits });
	const profile = await profileOf(userId);
	return {
		name: profile?.name ?? "",
		steamId: profile?.steamId ?? "",
		userId,
	};
}

const themeItem = async () =>
	(await siteStoreItems("flair", [THEME])).get(THEME);

/** A theme bought while it was the whole set; the id of the copy. */
async function buyOldTheme(owner: Player): Promise<string> {
	const [id] = await grantItems(
		owner,
		String(await themeItem()),
		1,
		undefined,
		{
			cause: { origin: "shop" },
			paidPrice: WHOLE,
		}
	);
	return String(id);
}

const owned = async ({ steamId }: Player) =>
	(await getMyFlair(steamId)).owned.toSorted();

const copiesOf = ({ userId }: Player) =>
	InventoryItemModel.find({ quantity: { $gt: 0 }, userId }).lean();

const FULL = SET.toSorted();

const markers = () =>
	mongoose.connection.collection<{ _id: string; parcels?: Date }>(
		"data_migrations"
	);

/** A copy goes into a gift for `to`; the call that opens the gift. */
async function putInGift(
	giver: Player,
	to: Player,
	copy: string,
	kind: "birthday" | "santa" = "santa"
): Promise<() => Promise<void>> {
	const id = new mongoose.Types.ObjectId();
	const ref = {
		id,
		type: kind === "santa" ? "SecretSantaParcel" : "BirthdayGift",
	};
	const items = await withTransaction(async (session) => {
		const copies = await wrapInParcel(giver.userId, [copy], ref, session);
		if (!copies) {
			throw new Error("the copy is not theirs");
		}
		return copies;
	});
	if (kind === "santa") {
		await SecretSantaParcelModel.create({
			_id: id,
			eventId: new mongoose.Types.ObjectId(),
			items,
			live: true,
			recipientId: to.userId,
			santaId: giver.userId,
			santaSteamId: giver.steamId,
		});
	} else {
		await BirthdayGiftModel.create({
			_id: id,
			birthdayYear: 2026,
			items,
			receiverId: to.userId,
			receiverSteamId: to.steamId,
			senderId: giver.userId,
			senderSteamId: giver.steamId,
		});
	}
	return async () => {
		await withTransaction((session) =>
			unwrapFromParcel(items, giver.userId, to, ref, session)
		);
		const opened = { $set: { openedAt: new Date(), state: "opened" as const } };
		await SecretSantaParcelModel.updateOne({ _id: id }, opened);
		await BirthdayGiftModel.updateOne({ _id: id }, opened);
	};
}

/** The site as it was before the step: a theme costs what the set does. */
beforeEach(async () => {
	await ensureSiteItems();
	await Promise.all([
		BirthdayGiftModel.deleteMany({}),
		InventoryItemModel.deleteMany({}),
		SecretSantaParcelModel.deleteMany({}),
		ThemePieceGrantModel.deleteMany({}),
		StoreItemModel.updateOne({ _id: await themeItem() }, { price: WHOLE }),
		markers().deleteOne({ _id: THEME_PIECES_ID }),
	]);
});

describe("the grant", () => {
	test("gives the five pieces once, however often it runs", async () => {
		const owner = await player();
		await buyOldTheme(owner);
		expect(await giveThemePieces()).toEqual({ given: 1, waiting: 0 });
		expect(await giveThemePieces()).toEqual({ given: 0, waiting: 0 });
		expect(await copiesOf(owner)).toHaveLength(SET.length);
		expect(await owned(owner)).toEqual(FULL);
		expect((await StoreItemModel.findById(await themeItem()))?.price).toBe(
			ALONE
		);
		expect(
			await NotificationModel.countDocuments({
				recipientId: owner.userId,
				type: "flair.theme-pieces",
			})
		).toBe(1);
	});

	test("several servers at once give it once", async () => {
		const owner = await player();
		await buyOldTheme(owner);
		const { failed } = await race(4, () => giveThemePieces());
		expect(failed).toEqual([]);
		await giveThemePieces();
		expect(await copiesOf(owner)).toHaveLength(SET.length);
	});

	test("every copy counts, a second one too", async () => {
		const [two, one] = [await player(), await player()];
		await buyOldTheme(two);
		await buyOldTheme(two);
		await buyOldTheme(one);
		expect(await giveThemePieces()).toEqual({ given: 3, waiting: 0 });
		expect(await copiesOf(two)).toHaveLength(2 * SET.length);
		expect(await copiesOf(one)).toHaveLength(SET.length);
	});

	test("the shop buys the set back for what the theme was worth", async () => {
		const owner = await player();
		await buyOldTheme(owner);
		await giveThemePieces();
		for (const { _id } of await copiesOf(owner)) {
			// biome-ignore lint/performance/noAwaitInLoops: one sale at a time
			await sellItem(owner, _id);
		}
		expect((await profileOf(owner.userId))?.credits).toBe(WHOLE * 0.6);
	});

	test("a theme bought alone afterwards gives nothing", async () => {
		await giveThemePieces();
		const owner = await player();
		await grantItems(owner, String(await themeItem()), 1, undefined, {
			cause: { origin: "shop" },
			paidPrice: ALONE,
		});
		expect(await giveThemePieces()).toEqual({ given: 0, waiting: 0 });
		expect(await owned(owner)).toEqual([THEME]);
	});

	test("one sold whole while the servers changed still counts, a day later not", async () => {
		await giveThemePieces();
		const owner = await player();
		await buyOldTheme(owner);
		expect(await giveThemePieces(new Date(Date.now() + DAY_MS))).toEqual({
			given: 0,
			waiting: 0,
		});
		expect(await giveThemePieces()).toEqual({ given: 1, waiting: 0 });
		expect(await owned(owner)).toEqual(FULL);
	});
});

describe("a player who wears the theme", () => {
	test("keeps the look they had", async () => {
		const owner = await player();
		await buyOldTheme(owner);
		await ProfileModel.updateOne(
			{ userId: owner.userId },
			{
				$set: {
					flair: {
						banner: "banner-dots",
						frame: "frame-laurel",
						hat: "hat-crown",
						theme: THEME,
						themeOver: ["frame"],
					},
				},
			}
		);
		await giveThemePieces();
		expect((await getMyFlair(owner.steamId)).equipped).toMatchObject({
			banner: "banner-theme-titan",
			frame: "frame-laurel",
			hat: "hat-crown",
			nameplate: "plate-theme-titan",
			nameStyle: "name-theme-titan",
			theme: THEME,
		});
	});
});

describe("a copy that is on its way", () => {
	test("listed: the buyer gets the pieces, not the seller", async () => {
		const [seller, buyer] = [await player(), await player(WHOLE)];
		const listing = await createListing(
			seller,
			await buyOldTheme(seller),
			WHOLE
		);
		expect(await giveThemePieces()).toEqual({ given: 0, waiting: 1 });
		await buyListing(buyer, listing.id);
		expect(await giveThemePieces()).toEqual({ given: 1, waiting: 0 });
		expect(await owned(buyer)).toEqual(FULL);
		expect(await owned(seller)).toEqual([]);
	});

	test("offered in a trade: whoever ends up with it gets them", async () => {
		const [sender, friend] = [await player(), await player()];
		const copy = await buyOldTheme(sender);
		const offer = await sendOffer(
			sender,
			{
				message: "",
				myCredits: 0,
				myGems: 0,
				myItems: [copy],
				partner: String(friend.userId),
				secret: await getOrCreateSecret(friend.userId),
				theirCredits: 0,
				theirGems: 0,
				theirItems: [],
			},
			crypto.randomUUID()
		);
		expect(await giveThemePieces()).toEqual({ given: 0, waiting: 1 });
		await acceptOffer(friend, offer.id);
		expect(await giveThemePieces()).toEqual({ given: 1, waiting: 0 });
		expect(await owned(friend)).toEqual(FULL);
		expect(await owned(sender)).toEqual([]);
	});

	test("wrapped as a present: once it is unwrapped", async () => {
		const owner = await player();
		const _id = await buyOldTheme(owner);
		await InventoryItemModel.updateOne(
			{ _id },
			{ $set: { wrap: { at: new Date(), by: owner.userId } } }
		);
		expect(await giveThemePieces()).toEqual({ given: 0, waiting: 1 });
		await InventoryItemModel.updateOne({ _id }, { $unset: { wrap: 1 } });
		expect(await giveThemePieces()).toEqual({ given: 1, waiting: 0 });
	});
});

describe("a copy in a gift parcel", () => {
	for (const kind of ["santa", "birthday"] as const) {
		test(`${kind}: whoever opens it gets the pieces, not the giver`, async () => {
			const [giver, friend] = [await player(), await player()];
			const copy = await buyOldTheme(giver);
			const open = await putInGift(giver, friend, copy, kind);
			expect(await giveThemePieces()).toEqual({ given: 0, waiting: 1 });
			await open();
			expect(await giveThemePieces()).toEqual({ given: 1, waiting: 0 });
			expect(await giveThemePieces()).toEqual({ given: 0, waiting: 0 });
			expect(await owned(friend)).toEqual(FULL);
			expect(await owned(giver)).toEqual([]);
		});
	}

	test("left out by the first version and opened since: still gets them", async () => {
		const [giver, friend] = [await player(), await player()];
		const open = await putInGift(giver, friend, await buyOldTheme(giver));
		await giveThemePieces();
		// The marker and the list as the first version left them.
		await ThemePieceGrantModel.deleteMany({});
		await markers().updateOne(
			{ _id: THEME_PIECES_ID },
			{ $unset: { parcels: 1 } }
		);
		await open();
		const later = new Date(Date.now() + 2 * DAY_MS);
		expect(await giveThemePieces(later)).toEqual({ given: 1, waiting: 0 });
		expect(await giveThemePieces(later)).toEqual({ given: 0, waiting: 0 });
		expect(await owned(friend)).toEqual(FULL);
	});

	test("a theme bought alone after the step gives nothing", async () => {
		const [giver, friend] = [await player(), await player()];
		// The step ran two days ago, in its first version.
		await giveThemePieces(new Date(Date.now() - 2 * DAY_MS));
		await markers().updateOne(
			{ _id: THEME_PIECES_ID },
			{ $unset: { parcels: 1 } }
		);
		const [copy] = await grantItems(
			giver,
			String(await themeItem()),
			1,
			undefined,
			{ cause: { origin: "shop" }, paidPrice: ALONE }
		);
		const open = await putInGift(giver, friend, String(copy));
		await open();
		expect(await giveThemePieces()).toEqual({ given: 0, waiting: 0 });
		expect(await owned(friend)).toEqual([THEME]);
	});
});

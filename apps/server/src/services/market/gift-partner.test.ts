// "Send" is a trade offer that asks for nothing. These tests pin what makes it
// safe: nothing moves until the receiver accepts, the "let anyone send me
// gifts" setting only ever opens gift-only offers (it can not be used to
// request items, credits or gems without the trade URL secret), and it is off
// by default. Requires the local replica set.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	createDb,
	InventoryItemModel,
	LedgerEntryModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
	TradeOfferModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import type { Actor } from "./common";
import {
	getGiftSetting,
	giftAccess,
	isGiftOnly,
	setGiftSetting,
} from "./gift-partner";
import { getOrCreateSecret } from "./trade-partner";
import {
	acceptOffer,
	declineOffer,
	type SendOfferInput,
	sendOffer,
} from "./trades";

let steamCounter = 76_561_198_500_000_000n;

async function makeUser(
	name: string,
	balances: { credits?: number; gems?: number } = {},
	settings: Record<string, unknown> = {}
): Promise<Actor> {
	const userId = new mongoose.Types.ObjectId();
	steamCounter += 1n;
	const steamId = String(steamCounter);
	await ProfileModel.create({
		credits: balances.credits ?? 0,
		gems: balances.gems ?? 0,
		name,
		settings,
		steamId,
		userId,
	});
	return { name, steamId, userId };
}

async function balanceOf(actor: Actor) {
	const p = await ProfileModel.findOne({ userId: actor.userId }).lean();
	return { credits: p?.credits ?? 0, gems: p?.gems ?? 0 };
}

async function giveItem(actor: Actor) {
	const item = await StoreItemModel.create({
		name: "Gift Hat",
		price: 1000,
		quality: "Rare",
	});
	const row = await InventoryItemModel.create({
		itemId: item._id,
		steamId: actor.steamId,
		userId: actor.userId,
	});
	return String(row._id);
}

const ownerOf = async (inventoryItemId: string) =>
	String((await InventoryItemModel.findById(inventoryItemId).lean())?.userId);

const offerTo = (
	partner: Actor,
	fields: Partial<SendOfferInput> = {}
): SendOfferInput => ({
	message: "",
	myCredits: 0,
	myGems: 0,
	myItems: [],
	partner: String(partner.userId),
	secret: "",
	theirCredits: 0,
	theirGems: 0,
	theirItems: [],
	...fields,
});

beforeAll(async () => {
	await createDb({ DATABASE_URL: SERVER_TEST_DB_URL, NODE_ENV: "test" });
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("isGiftOnly", () => {
	test("is true only when nothing at all is requested", () => {
		const base = {
			partner: "x",
			secret: "",
			theirCredits: 0,
			theirGems: 0,
			theirItems: [],
		};
		expect(isGiftOnly(base)).toBe(true);
		expect(isGiftOnly({ ...base, theirCredits: 1 })).toBe(false);
		expect(isGiftOnly({ ...base, theirGems: 1 })).toBe(false);
		expect(isGiftOnly({ ...base, theirItems: ["a"] })).toBe(false);
	});
});

describe("the gift setting", () => {
	test("is off by default and belongs to its player", async () => {
		const [ann, ben] = [await makeUser("Ann"), await makeUser("Ben")];
		expect(await getGiftSetting(ann.userId)).toEqual({ openGifts: false });
		expect(await setGiftSetting(ann.userId, true)).toEqual({ openGifts: true });
		expect(await giftAccess(String(ann.userId), ben.userId)).toEqual({
			needsLink: false,
			openGifts: true,
		});
		expect(await getGiftSetting(ben.userId)).toEqual({ openGifts: false });
		expect(await setGiftSetting(ann.userId, false)).toEqual({
			openGifts: false,
		});
		await expect(
			giftAccess(String(new mongoose.Types.ObjectId()), ben.userId)
		).rejects.toMatchObject({ code: "PARTNER_NOT_FOUND" });
	});

	test("a trade link is asked for only where one lets the gift in (#6749)", async () => {
		const sender = await makeUser("Asker", { credits: 5000 });
		const needsLink = async (settings: Record<string, unknown>) => {
			const to = await makeUser("Asked", {}, settings);
			const access = await giftAccess(String(to.userId), sender.userId);
			return { access: access.needsLink, to };
		};
		expect((await needsLink({})).access).toBe(true);
		expect((await needsLink({ tradeOffersTitan: "private" })).access).toBe(
			false
		);
		const open = await needsLink({ tradeOffersTitan: "everyone" });
		expect(open.access).toBe(false);
		// The same answer as the offer itself gets.
		const sent = await sendOffer(sender, offerTo(open.to, { myCredits: 100 }));
		expect(sent.id).toBeDefined();
	});
});

describe("sending a gift", () => {
	test("without the trade URL it needs the receiver's setting", async () => {
		const sender = await makeUser("Sender", { credits: 5000, gems: 100 });
		const closed = await makeUser("Closed");
		await getOrCreateSecret(closed.userId);
		await expect(
			sendOffer(sender, offerTo(closed, { myCredits: 1000 }))
		).rejects.toMatchObject({ code: "SECRET_MISMATCH" });
		// With the right secret it works as it always did.
		const secret = await getOrCreateSecret(closed.userId);
		const viaUrl = await sendOffer(
			sender,
			offerTo(closed, { myCredits: 1000, secret })
		);
		expect(viaUrl.id).toBeDefined();
		expect(
			await TradeOfferModel.countDocuments({ partnerId: closed.userId })
		).toBe(1);
	});

	test("with the setting on: a gift opens, and nothing moves until it is accepted", async () => {
		const sender = await makeUser("Giver", { credits: 5000, gems: 100 });
		const receiver = await makeUser("Taker", {}, { openGifts: true });
		const hat = await giveItem(sender);
		const offer = await sendOffer(
			sender,
			offerTo(receiver, { myCredits: 1500, myGems: 40, myItems: [hat] })
		);
		// Sent, not accepted: balances, the item and the ledger are untouched.
		expect(await balanceOf(sender)).toEqual({ credits: 5000, gems: 100 });
		expect(await balanceOf(receiver)).toEqual({ credits: 0, gems: 0 });
		expect(await ownerOf(hat)).toBe(String(sender.userId));
		expect(await LedgerEntryModel.countDocuments({})).toBe(0);
		const stored = await TradeOfferModel.findById(offer.id).lean();
		expect(stored).toMatchObject({
			partnerGems: 0,
			partnerMoney: 0,
			status: "pending",
		});
		// Only the receiver can accept; then everything moves, once.
		await expect(acceptOffer(sender, offer.id)).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
		const results = await Promise.allSettled([
			acceptOffer(receiver, offer.id),
			acceptOffer(receiver, offer.id),
		]);
		expect(
			results.filter((r) => r.status === "fulfilled").length
		).toBeGreaterThanOrEqual(1);
		expect(await balanceOf(sender)).toEqual({ credits: 3500, gems: 60 });
		expect(await balanceOf(receiver)).toEqual({ credits: 1500, gems: 40 });
		expect(await ownerOf(hat)).toBe(String(receiver.userId));
		// Credits and gems are conserved.
		const moved = await LedgerEntryModel.find({}).lean();
		expect(moved.reduce((n, e) => n + e.delta, 0)).toBe(0);
	});

	test("a declined gift changes nothing", async () => {
		const sender = await makeUser("Giver2", { gems: 30 });
		const receiver = await makeUser("Taker2", {}, { openGifts: true });
		const offer = await sendOffer(sender, offerTo(receiver, { myGems: 30 }));
		await declineOffer(receiver, offer.id);
		expect(await balanceOf(sender)).toEqual({ credits: 0, gems: 30 });
		expect(await balanceOf(receiver)).toEqual({ credits: 0, gems: 0 });
		await expect(acceptOffer(receiver, offer.id)).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
	});

	test("the setting can not be used to request anything", async () => {
		const asker = await makeUser("Asker", { credits: 100 });
		const open = await makeUser(
			"Open",
			{ credits: 9000, gems: 900 },
			{ openGifts: true }
		);
		const theirHat = await giveItem(open);
		const requests: Partial<SendOfferInput>[] = [
			{ myCredits: 100, theirCredits: 1 },
			{ myCredits: 100, theirGems: 1 },
			{ myCredits: 100, theirItems: [theirHat] },
			{ theirCredits: 9000 },
		];
		for (const fields of requests) {
			// biome-ignore lint/performance/noAwaitInLoops: four small cases
			await expect(
				sendOffer(asker, offerTo(open, fields))
			).rejects.toMatchObject({ code: "SECRET_MISMATCH" });
			// A wrong secret does not help either.
			await expect(
				sendOffer(asker, offerTo(open, { ...fields, secret: "wrongkey" }))
			).rejects.toMatchObject({ code: "SECRET_MISMATCH" });
		}
		expect(
			await TradeOfferModel.countDocuments({ partnerId: open.userId })
		).toBe(0);
		expect(await balanceOf(open)).toEqual({ credits: 9000, gems: 900 });
		expect(await ownerOf(theirHat)).toBe(String(open.userId));
		// A plain gift to the same player still opens.
		const gift = await sendOffer(asker, offerTo(open, { myCredits: 100 }));
		expect(gift.id).toBeDefined();
	});

	test("an empty offer and an offer to yourself are refused", async () => {
		const me = await makeUser("Solo", { credits: 100 }, { openGifts: true });
		const open = await makeUser("Open2", {}, { openGifts: true });
		await expect(sendOffer(me, offerTo(open))).rejects.toMatchObject({
			code: "EMPTY",
		});
		await expect(
			sendOffer(me, offerTo(me, { myCredits: 100 }))
		).rejects.toMatchObject({ code: "SELF" });
		await expect(
			sendOffer(me, offerTo(open, { myCredits: 101 }))
		).rejects.toMatchObject({ code: "INSUFFICIENT" });
	});
});

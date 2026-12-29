// A gift off a wishlist by trade offer (#4987): opens without the trade link
// for who may see the list, holds only items on it, asks for nothing, and
// moves nothing before the player accepts. Requires the local replica set.
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import {
	createDb,
	FollowModel,
	InventoryItemModel,
	mongoose,
	ProfileModel,
	StoreFavouriteModel,
	StoreItemModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { invalidateStoreCatalog } from "../inventory/catalog-cache";
import type { Actor } from "../market/common";
import { acceptOffer, type SendOfferInput, sendOffer } from "../market/trades";

let steamCounter = 76_561_198_510_000_000n;
let owner: Actor;
let giver: Actor;
let wished: string;
let other: string;

async function makeUser(
	name: string,
	settings: Record<string, unknown> = {}
): Promise<Actor> {
	const userId = new mongoose.Types.ObjectId();
	steamCounter += 1n;
	const steamId = String(steamCounter);
	await ProfileModel.create({ credits: 500, name, settings, steamId, userId });
	return { name, steamId, userId };
}

const befriend = (a: Actor, b: Actor) =>
	FollowModel.create([
		{ followerId: a.userId, followeeId: b.userId },
		{ followerId: b.userId, followeeId: a.userId },
	]);

/** A copy of a new item for `actor`; the ids of the copy and the item. */
async function giveItem(actor: Actor, fields: Record<string, unknown> = {}) {
	const item = await StoreItemModel.create({
		name: "Wished Hat",
		price: 1000,
		quality: "Rare",
		...fields,
	});
	const row = await InventoryItemModel.create({
		itemId: item._id,
		steamId: actor.steamId,
		userId: actor.userId,
	});
	return { copy: String(row._id), itemId: item._id };
}

const offer = (fields: Partial<SendOfferInput> = {}): SendOfferInput => ({
	message: "",
	myCredits: 0,
	myGems: 0,
	myItems: [wished],
	partner: String(owner.userId),
	secret: "",
	theirCredits: 0,
	theirGems: 0,
	theirItems: [],
	...fields,
});

const setOwner = (settings: Record<string, unknown>) =>
	ProfileModel.updateOne(
		{ userId: owner.userId },
		{
			$set: Object.fromEntries(
				Object.entries(settings).map(([key, value]) => [
					`settings.${key}`,
					value,
				])
			),
		}
	);

beforeAll(async () => {
	await createDb({ DATABASE_URL: SERVER_TEST_DB_URL, NODE_ENV: "test" });
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

beforeEach(async () => {
	owner = await makeUser("Wisher", { wishlist: "friends" });
	giver = await makeUser("Giver");
	await befriend(owner, giver);
	const hat = await giveItem(giver);
	wished = hat.copy;
	other = (await giveItem(giver)).copy;
	await StoreFavouriteModel.create({
		itemId: hat.itemId,
		userId: owner.userId,
	});
});

test("a friend gives an item of the list, and it moves on accept", async () => {
	const sent = await sendOffer(giver, offer());
	const holder = async () =>
		String((await InventoryItemModel.findById(wished).lean())?.userId);
	expect(await holder()).toBe(String(giver.userId));
	await acceptOffer(owner, sent.id);
	expect(await holder()).toBe(String(owner.userId));
});

test("anything else still needs the trade link", async () => {
	const theirs = (await giveItem(owner)).copy;
	const refused: Partial<SendOfferInput>[] = [
		{ myItems: [other] },
		{ myItems: [wished, other] },
		{ myCredits: 100, myItems: [] },
		{ myCredits: 100 },
		{ theirCredits: 1 },
		{ theirItems: [theirs] },
	];
	for (const fields of refused) {
		// biome-ignore lint/performance/noAwaitInLoops: a few small cases
		await expect(sendOffer(giver, offer(fields))).rejects.toMatchObject({
			code: "SECRET_MISMATCH",
		});
	}
});

test("who may not see the list may not send for it", async () => {
	const stranger = await makeUser("Stranger");
	const hat = await giveItem(stranger);
	await StoreFavouriteModel.create({
		itemId: hat.itemId,
		userId: owner.userId,
	});
	const send = () => sendOffer(stranger, offer({ myItems: [hat.copy] }));
	await expect(send()).rejects.toMatchObject({ code: "SECRET_MISMATCH" });
	await setOwner({ wishlist: "everyone" });
	expect((await send()).id).toBeDefined();
	await setOwner({ wishlist: "private" });
	await expect(sendOffer(giver, offer())).rejects.toMatchObject({
		code: "SECRET_MISMATCH",
	});
});

test("a friend gives what the collection book misses, nobody else", async () => {
	const stranger = await makeUser("Collector");
	const emotes = await Promise.all(
		[giver, stranger].map((actor) =>
			giveItem(actor, { name: `Emote ${actor.name}`, type: "Emote" })
		)
	);
	invalidateStoreCatalog();
	const [mine, theirs] = emotes.map((emote) => emote.copy) as [string, string];
	await expect(
		sendOffer(stranger, offer({ myItems: [theirs] }))
	).rejects.toMatchObject({ code: "SECRET_MISMATCH" });
	const sent = await sendOffer(giver, offer({ myItems: [mine, wished] }));
	await acceptOffer(owner, sent.id);
	// Now they have it, so a second one needs the link again.
	const again = await InventoryItemModel.create({
		itemId: emotes[0]?.itemId,
		steamId: giver.steamId,
		userId: giver.userId,
	});
	await expect(
		sendOffer(giver, offer({ myItems: [String(again._id)] }))
	).rejects.toMatchObject({ code: "SECRET_MISMATCH" });
});

test("a private inventory or closed trade offers stay closed", async () => {
	await setOwner({ privateInventory: true });
	await expect(sendOffer(giver, offer())).rejects.toMatchObject({
		code: "SECRET_MISMATCH",
	});
	await setOwner({ privateInventory: false, tradeOffersTitan: "private" });
	await expect(sendOffer(giver, offer())).rejects.toMatchObject({
		code: "OFFERS_CLOSED",
	});
});

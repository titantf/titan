// A Chemistry Set uses its copies up, so one with something of its own is never
// counted or poured in (#4269).
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";

import { findFlairItem } from "@hype/contracts/flair-catalog";
import {
	SITE_FLAIR_IDS,
	SITE_ITEM_TYPE,
	siteItemFunction,
	siteItemLegacyId,
} from "@hype/contracts/site-items";
import {
	InventoryItemModel,
	ProfileModel,
	TradeItemModel,
	TradeOfferModel,
	TradePostModel,
} from "@hype/db";

import { addCopies, startSet } from "./bench";
import { countCopies, countEligible } from "./copies";
import {
	connectTestDb,
	disconnectTestDb,
	giveCopies,
	giveSet,
	makeItem,
	makeOwner,
	resetTestDb,
} from "./test-helpers";
import { getOverview } from "./views";

const at = new Date();
const OWN: Record<string, unknown>[] = [
	{ paint: { at, key: "pink", spec: "#ff69b4" } },
	{ customName: { at, text: "Old Faithful" } },
	{ customText: { at, text: "Mine since day one" } },
	{ strange: { at, kills: 12 } },
	{ titleSize: { at, percent: 150 } },
	{ shiny: true },
];

beforeAll(connectTestDb, 60_000);
afterAll(disconnectTestDb, 60_000);
beforeEach(resetTestDb);

test("only the copies with nothing of their own are counted and poured in", async () => {
	const owner = await makeOwner();
	const target = await makeItem();
	const run = await startSet(owner, await giveSet(owner, target));
	await giveCopies(owner, target._id, OWN.length + 3);
	const rows = await InventoryItemModel.find().sort({ _id: 1 }).lean();
	// On a pet: one the player has, or the title comes off by itself.
	const own = [...OWN, { onPet: rows[0]?._id }];
	await Promise.all(
		own.map((fields, i) =>
			InventoryItemModel.collection.updateOne(
				{ _id: rows[i]?._id },
				{ $set: fields }
			)
		)
	);
	expect(await countCopies(owner, target._id)).toEqual({
		eligible: 2,
		protectedCopies: 0,
	});
	const counts = await countEligible(owner, [target._id]);
	expect(counts.get(String(target._id))).toBe(2);
	expect((await addCopies(owner, run.id, 10, true)).added).toBe(2);
	await expect(addCopies(owner, run.id, 1, true)).rejects.toMatchObject({
		code: "CHEMISTRY_NOT_ENOUGH_COPIES",
	});
	const left = await InventoryItemModel.find().sort({ _id: 1 }).lean();
	expect(left.map((row) => String(row._id))).toEqual(
		rows.slice(0, own.length).map((row) => String(row._id))
	);
});

test("a broken copy is never counted or poured in (#5184)", async () => {
	const owner = await makeOwner();
	const target = await makeItem();
	const run = await startSet(owner, await giveSet(owner, target));
	await giveCopies(owner, target._id, 2);
	const [broken] = await InventoryItemModel.find().sort({ _id: 1 }).lean();
	await InventoryItemModel.collection.updateOne(
		{ _id: broken?._id },
		{ $set: { weapon: { brokenAt: at } } }
	);
	expect(await countCopies(owner, target._id)).toEqual({
		eligible: 1,
		protectedCopies: 0,
	});
	expect((await addCopies(owner, run.id, 10, true)).added).toBe(1);
	const left = await InventoryItemModel.find().lean();
	expect(left.map((row) => String(row._id))).toEqual([String(broken?._id)]);
});

test("a wrapped set is neither listed nor started (#4636)", async () => {
	const owner = await makeOwner();
	const giver = await makeOwner();
	const present = await giveSet(owner, await makeItem());
	const wrap = { at, by: giver.userId };
	await InventoryItemModel.updateOne({ _id: present }, { $set: { wrap } });
	expect((await getOverview(owner)).unopened).toEqual([]);
	await expect(startSet(owner, present)).rejects.toMatchObject({
		code: "ITEM_WRAPPED",
	});
	await InventoryItemModel.updateOne({ _id: present }, { $unset: { wrap } });
	const { unopened } = await getOverview(owner);
	expect(unopened.map((set) => set.inventoryId)).toEqual([present]);
	await startSet(owner, present);
});

test("a copy in an open trade is never counted or poured in (#4637)", async () => {
	const owner = await makeOwner();
	const partner = await makeOwner();
	const target = await makeItem();
	const run = await startSet(owner, await giveSet(owner, target));
	await giveCopies(owner, target._id, 4);
	const rows = await InventoryItemModel.find().sort({ _id: 1 }).lean();
	const [offered, posted] = rows.map((row) => row._id);
	const offer = await TradeOfferModel.create({
		partnerId: partner.userId,
		partnerSteamId: partner.steamId,
		senderId: owner.userId,
		senderSteamId: owner.steamId,
		status: "pending",
	});
	await TradeItemModel.create({
		inventoryItemId: offered,
		itemId: target._id,
		ownerId: owner.userId,
		tradeId: offer._id,
	});
	await TradePostModel.create({
		code: "chemistry",
		expiresAt: new Date(Date.now() + 86_400_000),
		has: [{ inventoryItemId: posted, itemId: target._id }],
		slot: 0,
		status: "open",
		steamId: owner.steamId,
		userId: owner.userId,
	});
	expect(await countCopies(owner, target._id)).toEqual({
		eligible: 2,
		protectedCopies: 0,
	});
	const counts = await countEligible(owner, [target._id]);
	expect(counts.get(String(target._id))).toBe(2);
	expect((await addCopies(owner, run.id, 1, false)).added).toBe(1);
	expect((await addCopies(owner, run.id, 10, true)).added).toBe(1);
	const left = await InventoryItemModel.find().sort({ _id: 1 }).lean();
	expect(left.map((row) => String(row._id))).toEqual(
		[offered, posted].map(String)
	);
	// The trade is off: the copy is a spare one again.
	await TradeOfferModel.updateOne(
		{ _id: offer._id },
		{ $set: { status: "declined" } }
	);
	expect((await addCopies(owner, run.id, 10, true)).added).toBe(1);
});

test("one copy of a look worn on the website stays (#6703)", async () => {
	const hat = SITE_FLAIR_IDS.map(findFlairItem).find(
		(item) => item?.kind === "hat" && item.source.kind === "shop"
	);
	const looks = [
		{
			id: "stance-1",
			source: "wardrobe",
			worn: { wardrobe: { stance: "stance-1" } },
		},
		{ id: hat?.id ?? "", source: "flair", worn: { flair: { hat: hat?.id } } },
	] as const;
	for (const { id, source, worn } of looks) {
		// biome-ignore lint/performance/noAwaitInLoops: one player after the other
		const owner = await makeOwner();
		const target = await makeItem({
			function: siteItemFunction({ id, source }),
			legacyId: siteItemLegacyId({ id, source }),
			type: SITE_ITEM_TYPE,
		});
		const eligible = async () =>
			(await countEligible(owner, [target._id])).get(String(target._id));
		const run = await startSet(owner, await giveSet(owner, target));
		await giveCopies(owner, target._id, 3);
		expect(await eligible()).toBe(3);
		await ProfileModel.updateOne({ userId: owner.userId }, { $set: worn });
		expect(await eligible()).toBe(2);
		expect(await countCopies(owner, target._id)).toEqual({
			eligible: 2,
			protectedCopies: 1,
		});
		expect((await addCopies(owner, run.id, 10, false)).added).toBe(2);
		expect(
			await InventoryItemModel.countDocuments({
				itemId: target._id,
				userId: owner.userId,
			})
		).toBe(1);
		// Picked by the player, it goes in.
		expect((await addCopies(owner, run.id, 1, true)).added).toBe(1);
	}
});

test("the lowest level goes in first, not the oldest copy (#4638)", async () => {
	const owner = await makeOwner();
	const target = await makeItem();
	const run = await startSet(owner, await giveSet(owner, target));
	await giveCopies(owner, target._id, 3);
	const rows = await InventoryItemModel.find().sort({ _id: 1 }).lean();
	const levels = [60, 5, 9];
	await Promise.all(
		rows.map(({ _id }, i) =>
			InventoryItemModel.updateOne({ _id }, { $set: { level: levels[i] ?? 1 } })
		)
	);
	const levelsLeft = async () =>
		(await InventoryItemModel.find().sort({ _id: 1 }).lean()).map(
			(row) => row.level
		);
	await addCopies(owner, run.id, 1, false);
	expect(await levelsLeft()).toEqual([60, 9]);
	await addCopies(owner, run.id, 1, true);
	expect(await levelsLeft()).toEqual([60]);
});

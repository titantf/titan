// How many of an item a player has and has ever had (#1666): every copy
// counts once, the total never goes down, and what can't be proven or must
// not be told is not in it.
import { describe, expect, test } from "bun:test";
import {
	CollectionSlotModel,
	InventoryItemModel,
	ItemHistoryModel,
	mongoose,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { KEPT_WEAPON_ITEM_TYPE } from "@hype/game-contract";

import { acceptOffer } from "../market/trades";
import { invalidateStoreCatalog } from "./catalog-cache";
import { craftSet } from "./chests";
import { slotIntoCollection } from "./collection";
import { collectionBook } from "./collection-book";
import { unwrapItem, wrapItem } from "./gift-wrap";
import { ensureGiftWrapItem, GIFT_WRAP_ID } from "./gift-wrap-item";
import {
	actor,
	giveCopy,
	makePlayer,
	makeStoreItem,
	type Oid,
	type Player,
	rowIdOf,
	sendTrade,
	setupHistoryDb,
} from "./history-test-helpers";
import { holdItems, releaseHeldItems } from "./holds";
import { endCopy } from "./item-gateway";
import { unwrapFromParcel, wrapInParcel } from "./item-gateway-parcel";
import { deleteItem, grantItems } from "./items";
import { itemOwnership } from "./ownership-counts";

setupHistoryDb();

const FIRST_CARD = 3201;
const CARDS = 9;

/** The player's own view of an item: [now, total]. */
const mine = async (player: Player, itemId: Oid) => {
	const { now, total } = await itemOwnership(
		player.userId,
		itemId,
		player.userId
	);
	return [now, total];
};

const makeTradable = async () => {
	const item = await makeStoreItem({ name: "Party Hat", type: "Trail" });
	await StoreItemModel.updateOne(
		{ _id: item._id },
		{ $set: { isTradable: true } }
	);
	return item;
};

/** `from` gives the copy with this serial to `to` in a trade. */
const pass = async (from: Player, to: Player, serial: number) =>
	acceptOffer(actor(to), await sendTrade(from, to, [await rowIdOf(serial)]));

/** A row from before the item history: no serial, no entry. */
const oldRow = async (player: Player, itemId: Oid) => {
	const row = await InventoryItemModel.create({
		itemId,
		steamId: player.steamId,
		userId: player.userId,
	});
	return String(row._id);
};

describe("a copy counts once and stays counted", () => {
	test("getting, deleting and getting another", async () => {
		const player = await makePlayer("Scout");
		const hat = await makeStoreItem();
		expect(await mine(player, hat._id)).toEqual([0, 0]);
		const { id } = await giveCopy(player, hat._id);
		await giveCopy(player, hat._id);
		expect(await mine(player, hat._id)).toEqual([2, 2]);
		await deleteItem(player, id);
		expect(await mine(player, hat._id)).toEqual([1, 2]);
		await giveCopy(player, hat._id);
		expect(await mine(player, hat._id)).toEqual([2, 3]);
	});

	test("traded away and back is the same copy", async () => {
		const ann = await makePlayer("Ann");
		const ben = await makePlayer("Ben");
		const hat = await makeTradable();
		const { serial } = await giveCopy(ann, hat._id);
		await pass(ann, ben, serial);
		expect(await mine(ann, hat._id)).toEqual([0, 1]);
		expect(await mine(ben, hat._id)).toEqual([1, 1]);
		await pass(ben, ann, serial);
		expect(await mine(ann, hat._id)).toEqual([1, 1]);
		expect(await mine(ben, hat._id)).toEqual([0, 1]);
	});

	test("crafting uses the cards up, not their count", async () => {
		const player = await makePlayer("Crafter");
		const cards = await Promise.all(
			Array.from({ length: CARDS }, (_, i) =>
				// No price: the crate must not hand a card back.
				makeStoreItem({
					legacyId: FIRST_CARD + i,
					price: 0,
					type: "Trading Card",
				})
			)
		);
		await Promise.all(
			["Uncommon", "Rare", "Epic", "Legendary"].map((quality) =>
				makeStoreItem({ price: 100, quality })
			)
		);
		await Promise.all(cards.map((card) => giveCopy(player, card._id)));
		await craftSet(player, 1);
		for (const card of cards) {
			// biome-ignore lint/performance/noAwaitInLoops: one card after the other
			expect(await mine(player, card._id)).toEqual([0, 1]);
		}
	});

	test("an old copy without a history counts before and after it leaves", async () => {
		const player = await makePlayer("Veteran");
		const hat = await makeStoreItem();
		const id = await oldRow(player, hat._id);
		await oldRow(player, hat._id);
		expect(await mine(player, hat._id)).toEqual([2, 2]);
		await deleteItem(player, id);
		expect(await mine(player, hat._id)).toEqual([1, 2]);
	});

	test("an old stack counts every copy in it (#6583)", async () => {
		const player = await makePlayer("Collector");
		const hat = await makeStoreItem();
		const id = await oldRow(player, hat._id);
		await InventoryItemModel.updateOne({ _id: id }, { $set: { quantity: 3 } });
		expect(await mine(player, hat._id)).toEqual([3, 3]);
		await deleteItem(player, id);
		expect(await mine(player, hat._id)).toEqual([2, 3]);
	});

	test("a game or a parcel that holds the copy does not take it off", async () => {
		const player = await makePlayer("Gambler");
		const hat = await makeStoreItem();
		const { id, serial } = await giveCopy(player, hat._id);
		const ref = {
			refId: new mongoose.Types.ObjectId(),
			refType: "Coinflip",
		};
		await withTransaction((session) =>
			holdItems(player.userId, [id], ref, session)
		);
		expect(await mine(player, hat._id)).toEqual([0, 1]);
		await withTransaction((session) => releaseHeldItems(ref, session));
		expect(await mine(player, hat._id)).toEqual([1, 1]);

		const parcel = {
			id: new mongoose.Types.ObjectId(),
			type: "SecretSantaParcel",
		};
		const row = await rowIdOf(serial);
		const copies = await withTransaction((session) =>
			wrapInParcel(player.userId, [row], parcel, session)
		);
		expect(await mine(player, hat._id)).toEqual([0, 1]);
		await withTransaction((session) =>
			unwrapFromParcel(copies ?? [], player.userId, player, parcel, session)
		);
		expect(await mine(player, hat._id)).toEqual([1, 1]);
	});

	test("a refund gives back what they had: no new copy", async () => {
		const player = await makePlayer("Refunded");
		const hat = await makeStoreItem();
		const { id } = await giveCopy(player, hat._id);
		await deleteItem(player, id);
		const [again] = await grantItems(player, hat._id, 1, undefined, {
			cause: { origin: "refund" },
		});
		expect(await mine(player, hat._id)).toEqual([1, 1]);
		await deleteItem(player, String(again));
		expect(await mine(player, hat._id)).toEqual([0, 1]);
	});
});

describe("slotting", () => {
	test("a slotted copy stays in the total", async () => {
		const player = await makePlayer("Collector");
		const emote = await makeStoreItem({ name: "Emote: Wave", type: "Emote" });
		const { id } = await giveCopy(player, emote._id);
		await slotIntoCollection(player, id);
		expect(await mine(player, emote._id)).toEqual([0, 1]);
	});

	test("one slotted before the history counts as one copy", async () => {
		const player = await makePlayer("Early");
		const emote = await makeStoreItem({ name: "Emote: Wave", type: "Emote" });
		await CollectionSlotModel.create({
			itemId: emote._id,
			steamId: player.steamId,
			userId: player.userId,
		});
		expect(await mine(player, emote._id)).toEqual([0, 1]);
		await giveCopy(player, emote._id);
		expect(await mine(player, emote._id)).toEqual([1, 2]);
	});
});

describe("weapons that broke", () => {
	const makeWeapon = () =>
		makeStoreItem({
			name: "Robot Scattergun",
			price: 0,
			type: KEPT_WEAPON_ITEM_TYPE,
		});

	/** The entry a weapon at zero gets while it stays in the inventory. */
	const breakCopy = (player: Player, itemId: Oid, serial: number) =>
		ItemHistoryModel.collection.insertOne({
			at: new Date(),
			event: "broken",
			holderId: player.userId,
			itemId,
			location: "inventory",
			recorded: true,
			seq: 1,
			serial,
			userIds: [player.userId],
			via: "worn-out",
		});

	test("counted once, still there or thrown away", async () => {
		const player = await makePlayer("Robot hunter");
		const gun = await makeWeapon();
		const { id, serial } = await giveCopy(player, gun._id);
		await breakCopy(player, gun._id, serial);
		const broke = () => itemOwnership(player.userId, gun._id, player.userId);
		expect(await broke()).toEqual({ broken: 1, now: 1, total: 1 });
		await withTransaction((session) =>
			endCopy({ _id: id }, { event: "destroyed", via: "worn-out" }, session)
		);
		expect(await broke()).toEqual({ broken: 1, now: 0, total: 1 });
	});

	test("the book lists them on their own, outside the percentage", async () => {
		const player = await makePlayer("Keeper");
		const gun = await makeWeapon();
		await makeStoreItem({ name: "Emote: Wave", type: "Emote" });
		await giveCopy(player, gun._id);
		invalidateStoreCatalog();
		const book = await collectionBook(player.userId, "book", true);
		expect(book).toMatchObject({ count: 0, total: 1 });
		expect(book.weapons).toMatchObject([
			{
				itemId: String(gun._id),
				owned: true,
				ownership: { broken: 0, now: 1, total: 1 },
			},
		]);
	});
});

describe("what the count must not tell", () => {
	const makePresent = async () => {
		const dana = await makePlayer("Dana");
		const kim = await makePlayer("Kim");
		const hat = await makeTradable();
		await ensureGiftWrapItem();
		const paper = await StoreItemModel.findOne({
			legacyId: GIFT_WRAP_ID,
		}).lean();
		if (!paper) {
			throw new Error("no Gift Wrap in the catalog");
		}
		await giveCopy(dana, paper._id);
		const { id, serial } = await giveCopy(dana, hat._id);
		await wrapItem(dana, id);
		return { dana, hat, kim, serial };
	};

	test("a present is no copy until it is opened", async () => {
		const { dana, hat, kim, serial } = await makePresent();
		expect(await mine(dana, hat._id)).toEqual([1, 1]);
		await pass(dana, kim, serial);
		expect(await mine(dana, hat._id)).toEqual([0, 1]);
		expect(await mine(kim, hat._id)).toEqual([0, 0]);
		await unwrapItem(kim, await rowIdOf(serial));
		expect(await mine(kim, hat._id)).toEqual([1, 1]);
	});

	test("nor when it is passed on unopened", async () => {
		const { dana, hat, kim, serial } = await makePresent();
		await pass(dana, kim, serial);
		await pass(kim, dana, serial);
		expect(await mine(kim, hat._id)).toEqual([0, 0]);
		expect(await mine(dana, hat._id)).toEqual([1, 1]);
	});

	test("a present next to copies of the player's own is still left out", async () => {
		const { dana, hat, kim, serial } = await makePresent();
		// Kim's own copy went out and came back: it has later entries as well.
		const { serial: own } = await giveCopy(kim, hat._id);
		await pass(kim, dana, own);
		await pass(dana, kim, own);
		await pass(dana, kim, serial);
		expect(await mine(kim, hat._id)).toEqual([1, 1]);
	});

	test("the book tells had before from never had, unless read without counts", async () => {
		const player = await makePlayer("Owner");
		const wave = await makeStoreItem({ name: "Emote: Wave", type: "Emote" });
		await makeStoreItem({ name: "Emote: Bow", type: "Emote" });
		const { id } = await giveCopy(player, wave._id);
		await deleteItem(player, id);
		invalidateStoreCatalog();
		const counts = async (options?: { counts: boolean }) => {
			const book = await collectionBook(player.userId, "book", false, options);
			return book.sections
				.flatMap((section) => section.items)
				.map((item) => [item.name, item.ownership?.total]);
		};
		expect(await counts()).toEqual([
			["Emote: Bow", undefined],
			["Emote: Wave", 1],
		]);
		expect(await counts({ counts: false })).toEqual([
			["Emote: Bow", undefined],
			["Emote: Wave", undefined],
		]);
	});

	test("without the counts the rest of the book is the same", async () => {
		const { dana, kim, serial } = await makePresent();
		const [bow, wave, clap] = await Promise.all(
			["Bow", "Wave", "Clap"].map((name) =>
				makeStoreItem({ name: `Emote: ${name}`, type: "Emote" })
			)
		);
		if (!(bow && wave && clap)) {
			throw new Error("no emotes");
		}
		// Slotted, in the backpack, gone, and a present somebody else wrapped.
		await slotIntoCollection(kim, (await giveCopy(kim, bow._id)).id);
		await giveCopy(kim, wave._id);
		await deleteItem(kim, (await giveCopy(kim, clap._id)).id);
		await pass(dana, kim, serial);
		invalidateStoreCatalog();
		const read = async (
			view: "book" | "checklist",
			isOwner: boolean,
			counts: boolean
		) => {
			const { count, percent, sections, total } = await collectionBook(
				kim.userId,
				view,
				isOwner,
				{ counts }
			);
			const items = sections.map((section) => ({
				...section,
				items: section.items.map(({ ownership: _, ...item }) => item),
			}));
			return { count, items, percent, total };
		};
		for (const view of ["book", "checklist"] as const) {
			for (const isOwner of [true, false]) {
				// biome-ignore lint/performance/noAwaitInLoops: one view after the other
				const [plain, full] = await Promise.all([
					read(view, isOwner, false),
					read(view, isOwner, true),
				]);
				expect(plain).toEqual(full);
				expect(plain.count).toBe(view === "book" ? 1 : 2);
			}
		}
	});
});

// Secret Santa gifts: what may be wrapped, and that wrapping, changing and
// unwrapping never copy or lose an item (also under concurrent requests and
// against a market listing of the same copy).
import { beforeEach, describe, expect, test } from "bun:test";

import type { SantaPaper } from "@hype/contracts/secret-santa";
import {
	InventoryItemModel,
	LoadoutSlotModel,
	MarketListingModel,
	SecretSantaParcelModel,
} from "@hype/db";

import { createListing } from "../market/listings";
import type { SantaActor } from "./common";
import { giftValues, listGiftable, loadGiftDefs } from "./gift-rules";
import { unwrapGift, wrapGift } from "./parcels";
import {
	census,
	codeOf,
	dec,
	give,
	inOrder,
	inventoryOf,
	makeItem,
	makePlayer,
	matchedEvent,
	setupSantaDb,
	TEST_MIN_CENTS,
	upTo,
	wipe,
} from "./test-helpers";

setupSantaDb();
beforeEach(wipe);

const NOW = dec(14);
const gift = (items: string[], paper: SantaPaper = "kraft", card = "") => ({
	card,
	items,
	paper,
});
const wrap = (player: SantaActor, items: string[], now = NOW) =>
	wrapGift(player, gift(items), now);
const liveParcels = () => SecretSantaParcelModel.find({ live: true }).lean();

describe("gift validation", () => {
	test("each item must be worth more than the minimum; 1 to 5 items", async () => {
		const { players } = await matchedEvent(3);
		const [santa] = players as [SantaActor];
		const atMinimum = await makeItem({ price: TEST_MIN_CENTS });
		const above = await makeItem({ price: TEST_MIN_CENTS + 1 });
		const [low] = await give(santa, atMinimum);
		const good = await give(santa, above, 6);
		// Exactly the minimum is not "more than".
		expect(await codeOf(() => wrap(santa, [low as string]))).toBe(
			"ITEM_BELOW_MINIMUM"
		);
		// One cheap item spoils the gift even when the others are worth plenty.
		expect(
			await codeOf(() => wrap(santa, [good[0] as string, low as string]))
		).toBe("ITEM_BELOW_MINIMUM");
		expect(await codeOf(() => wrap(santa, []))).toBe("GIFT_SIZE");
		expect(await codeOf(() => wrap(santa, good))).toBe("GIFT_SIZE");
		expect(await inventoryOf(santa)).toHaveLength(7);
		expect(await codeOf(() => wrap(santa, good.slice(0, 5)))).toBe("OK");
		expect(await inventoryOf(santa)).toHaveLength(2);
		const [parcel] = await liveParcels();
		expect(parcel?.items).toHaveLength(5);
		expect(
			parcel?.items.every((i) => i.valueCents === TEST_MIN_CENTS + 1)
		).toBe(true);
	});

	test("ownership, favourites and currency stand-ins", async () => {
		const { players } = await matchedEvent(3);
		const [santa, other] = players as [SantaActor, SantaActor];
		const trail = await makeItem({ price: 2000 });
		const [theirs] = await give(other, trail);
		const [fav] = await give(santa, trail, 1, { favourite: true });
		expect(await codeOf(() => wrap(santa, [theirs as string]))).toBe(
			"ITEM_UNAVAILABLE"
		);
		expect(await codeOf(() => wrap(santa, [fav as string]))).toBe("FAVOURITE");
		await inOrder(
			["Item_Gift25", "Item_GiftPlus", "Item_EXPPack1000", "Item_Refund"],
			async (fn) => {
				const [row] = await give(santa, await makeItem({ fn, price: 5000 }));
				expect(await codeOf(() => wrap(santa, [row as string]))).toBe(
					"ITEM_NOT_GIFTABLE"
				);
			}
		);
		expect(await liveParcels()).toHaveLength(0);
		expect(
			await InventoryItemModel.countDocuments({ userId: other.userId })
		).toBe(1);
	});

	test("a Titanium variant takes the shop value of its base item", async () => {
		await makeItem({ name: "Okami Trail", price: 1800 });
		const titanium = await makeItem({
			name: "Okami Trail",
			price: 0,
			quality: "Titanium",
		});
		const orphan = await makeItem({
			name: "No Base",
			price: 0,
			quality: "Titanium",
		});
		const values = await giftValues(await loadGiftDefs([titanium, orphan]));
		expect(values.get(String(titanium))).toBe(1800);
		expect(values.get(String(orphan))).toBe(0);
	});

	test("the gift builder lists only copies that qualify", async () => {
		const { event, players } = await matchedEvent(3);
		const [santa] = players as [SantaActor];
		const good = await give(santa, await makeItem({ price: 900 }), 2);
		await give(santa, await makeItem({ price: 400 }));
		await give(santa, await makeItem({ fn: "Item_Gift10", price: 1000 }));
		await give(santa, await makeItem({ price: 900 }), 1, { favourite: true });
		const page = await listGiftable(santa.userId, event.minItemValueCents, {
			limit: 20,
			page: 1,
			skip: 0,
		});
		expect(page.total).toBe(2);
		expect(page.items.map((i) => i.id).sort()).toEqual([...good].sort());
		expect(page.items[0]?.valueCents).toBe(900);
	});

	test("only a matched player, only while gift submissions are open", async () => {
		const { players } = await matchedEvent(3);
		const [santa] = players as [SantaActor];
		const outsider = await makePlayer();
		const item = await makeItem();
		const [mine] = await give(santa, item);
		const [theirs] = await give(outsider, item);
		expect(await codeOf(() => wrap(outsider, [theirs as string]))).toBe(
			"NOT_MATCHED"
		);
		expect(await codeOf(() => wrap(santa, [mine as string], dec(21)))).toBe(
			"GIFT_CLOSED"
		);
		expect(await codeOf(() => unwrapGift(santa, NOW))).toBe("NO_GIFT");
		expect(
			await codeOf(() => wrap(santa, [mine as string], dec(20, 23, 59)))
		).toBe("OK");
		expect(await codeOf(() => unwrapGift(santa, dec(21)))).toBe("GIFT_CLOSED");
	});
});

describe("item conservation", () => {
	test("wrap moves the rows into one parcel; unwrap brings the same rows back", async () => {
		const { players } = await matchedEvent(3);
		const [santa] = players as [SantaActor];
		const item = await makeItem();
		const rows = await give(santa, item, 3);
		await LoadoutSlotModel.create({
			itemId: item,
			preset: 0,
			slot: 4,
			userId: santa.userId,
		});
		const before = await census();
		await wrapGift(santa, gift(rows, "pine", "  Merry\u0000 Christmas  "), NOW);
		expect(await inventoryOf(santa)).toEqual([]);
		// The last copy left the inventory: it is unequipped too.
		expect(
			await LoadoutSlotModel.countDocuments({ userId: santa.userId })
		).toBe(0);
		const [parcel] = await liveParcels();
		expect(parcel?.card).toBe("Merry Christmas");
		expect(parcel?.paper).toBe("pine");
		expect((await census()).size).toBe(before.size);
		await unwrapGift(santa, NOW);
		expect(await inventoryOf(santa)).toEqual([...rows].sort());
		expect(await liveParcels()).toHaveLength(0);
		expect([...(await census()).keys()].sort()).toEqual(
			[...before.keys()].sort()
		);
	});

	test("random wrap, change and unwrap sequences never change the item count", async () => {
		const { players } = await matchedEvent(5);
		const item = await makeItem();
		await inOrder(players, (player) => give(player, item, 7));
		const total = (await census()).size;
		expect(total).toBe(35);
		let seed = 20_261_214;
		const rand = (n: number) => {
			seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
			return seed % n;
		};
		await inOrder(upTo(60), async () => {
			const player = players[rand(players.length)] as SantaActor;
			const owned = await inventoryOf(player);
			const parcel = await SecretSantaParcelModel.findOne({
				live: true,
				santaId: player.userId,
			}).lean();
			if (rand(3) === 0) {
				await codeOf(() => unwrapGift(player, NOW));
			} else {
				// A change may reuse copies that are in the parcel right now.
				const pool = [
					...owned,
					...(parcel?.items.map((i) => String(i.inventoryItemId)) ?? []),
				];
				const count = 1 + rand(5);
				const picks = [
					...new Set(
						Array.from({ length: count }, () => pool[rand(pool.length)])
					),
				];
				await wrap(player, picks as string[]);
			}
			expect((await census()).size).toBe(total);
			expect(
				await SecretSantaParcelModel.countDocuments({
					live: true,
					santaId: player.userId,
				})
			).toBeLessThanOrEqual(1);
		});
		// Every copy is either with its first owner or in that owner's parcel.
		expect(await InventoryItemModel.countDocuments({})).toBe(
			total - (await liveParcels()).reduce((sum, p) => sum + p.items.length, 0)
		);
	});

	test("concurrent wraps of the same copies: one parcel, nothing copied", async () => {
		const { players } = await matchedEvent(3);
		const [santa] = players as [SantaActor];
		const rows = await give(santa, await makeItem(), 4);
		const results = await Promise.allSettled([
			wrap(santa, rows.slice(0, 3)),
			wrap(santa, rows.slice(1, 4)),
			wrap(santa, rows.slice(0, 2)),
			wrap(santa, rows),
		]);
		expect(results.some((r) => r.status === "fulfilled")).toBe(true);
		const parcels = await liveParcels();
		expect(parcels).toHaveLength(1);
		const where = await census();
		expect(where.size).toBe(4);
		const inParcel = parcels[0]?.items.length ?? 0;
		expect((await inventoryOf(santa)).length + inParcel).toBe(4);
	});

	test("a wrap racing a market listing of the same copy: exactly one wins", async () => {
		const { players } = await matchedEvent(3);
		const [santa] = players as [SantaActor];
		const item = await makeItem({ price: 2000 });
		await inOrder(upTo(6), async () => {
			const [row] = (await give(santa, item)) as [string];
			const [wrapped, listed] = await Promise.allSettled([
				wrap(santa, [row]),
				createListing(santa, row, 1500),
			]);
			const inParcel = await SecretSantaParcelModel.countDocuments({
				"items.inventoryItemId": row,
				live: true,
			});
			const inListing = await MarketListingModel.countDocuments({
				"snapshot.inventoryItemId": row,
				status: "active",
			});
			expect(await InventoryItemModel.countDocuments({ _id: row })).toBe(0);
			expect(inParcel + inListing).toBe(1);
			expect(
				[wrapped.status, listed.status].filter((s) => s === "fulfilled")
			).toHaveLength(1);
			// The next round wraps a fresh copy: take the parcel back if the wrap won.
			if (inParcel === 1) {
				await unwrapGift(santa, NOW);
				await InventoryItemModel.deleteOne({ _id: row });
			}
		});
		// One copy per listing that won, none anywhere else.
		expect((await census()).size).toBe(
			await MarketListingModel.countDocuments({})
		);
	});

	test("a double unwrap returns the items once", async () => {
		const { players } = await matchedEvent(3);
		const [santa] = players as [SantaActor];
		const rows = await give(santa, await makeItem(), 2);
		await wrap(santa, rows);
		const results = await Promise.allSettled([
			unwrapGift(santa, NOW),
			unwrapGift(santa, NOW),
		]);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(await inventoryOf(santa)).toEqual([...rows].sort());
		expect((await census()).size).toBe(2);
	});
});

// The Secret Santa gift picker's list (#937): the WHOLE inventory comes
// back, and a copy that cannot go into a gift carries its reason instead of
// being left out.
import { beforeEach, describe, expect, test } from "bun:test";

import { PRESENT_NAME } from "@hype/contracts/gift-wrap";
import { BankItemModel, MarketListingModel, StoreItemModel } from "@hype/db";

import type { SantaActor } from "./common";
import {
	giftValues,
	heldReason,
	LISTED_REASON,
	listGiftable,
	loadGiftDefs,
} from "./gift-rules";
import { wrapGift } from "./parcels";
import {
	codeOf,
	dec,
	give,
	makeItem,
	openEvent,
	setupSantaDb,
	TEST_MIN_CENTS,
	wipe,
} from "./test-helpers";

setupSantaDb();
beforeEach(wipe);

const NOW = dec(14);

const makeDef = async (fields: Record<string, unknown>) =>
	(
		await StoreItemModel.create({
			function: "",
			name: `Def ${Math.random().toString(36).slice(2, 8)}`,
			price: 0,
			quality: "Rare",
			type: "Trail",
			...fields,
		})
	)._id;

describe("gift picker list", () => {
	test("lists every copy, newest first, with the reason a copy cannot go", async () => {
		const { event, players } = await openEvent(3);
		const [santa] = players as [SantaActor];
		const good = await give(santa, await makeItem({ price: 900 }), 2);
		const [cheap] = await give(santa, await makeItem({ price: 400 }));
		const [card] = await give(
			santa,
			await makeItem({ fn: "Item_Gift10", price: 1000 })
		);
		const [fav] = await give(santa, await makeItem({ price: 900 }), 1, {
			favourite: true,
		});
		const list = await listGiftable(santa.userId, event.minItemValueCents);
		expect(list.total).toBe(5);
		const byId = new Map(list.items.map((i) => [i.id, i]));
		for (const id of good) {
			expect(byId.get(id)?.blocked).toBeNull();
			expect(byId.get(id)?.valueCents).toBe(900);
		}
		expect(byId.get(cheap as string)?.blocked).toContain("more than $5.00");
		// Gift Shop items can be given (#1350).
		expect(byId.get(card as string)?.blocked).toBeNull();
		expect(byId.get(card as string)?.valueCents).toBe(1000);
		expect(byId.get(fav as string)?.blocked).toContain("Favourited");
		// Newest first.
		expect(list.items[0]?.id).toBe(fav as string);
		expect(list.items.every((i) => typeof i.addedAt === "string")).toBe(true);
	});

	test("a copy comes with its own details, a present as the present", async () => {
		const { event, players } = await openEvent(3);
		const [santa, other] = players as [SantaActor, SantaActor];
		const def = await makeItem({ price: 900 });
		const [plain] = await give(santa, def, 1, { level: 42, unusual: 13 });
		const [present] = await give(santa, def, 1, {
			level: 42,
			wrap: { at: NOW, by: other.userId },
		});
		const listed = await MarketListingModel.create({
			itemId: def,
			price: 1200,
			sellerId: santa.userId,
			snapshot: { level: 7 },
			status: "active",
		});
		const list = await listGiftable(santa.userId, event.minItemValueCents);
		const byId = new Map(list.items.map((i) => [i.id, i]));
		expect(byId.get(plain as string)).toMatchObject({
			level: 42,
			unusual: { id: 13 },
		});
		expect(byId.get(String(listed._id))?.level).toBe(7);
		const hidden = byId.get(present as string);
		expect(hidden).toMatchObject({ itemId: "", name: PRESENT_NAME });
		expect(hidden).not.toHaveProperty("level");
	});

	test("a present does not tell what the item inside is worth (#5330)", async () => {
		const { event, players } = await openEvent(3);
		const [santa, other] = players as [SantaActor, SantaActor];
		const dear = await makeItem({ price: 900 });
		const cheap = await makeItem({ name: "Cheap Secret", price: 400 });
		const theirs = { wrap: { at: NOW, by: other.userId } };
		const [good] = await give(santa, dear, 1, theirs);
		const [poor] = await give(santa, cheap, 1, theirs);
		const [own] = await give(santa, dear, 1, {
			wrap: { at: NOW, by: santa.userId },
		});
		const list = await listGiftable(santa.userId, event.minItemValueCents);
		const byId = new Map(list.items.map((i) => [i.id, i]));
		expect(byId.get(good as string)).toMatchObject({
			blocked: null,
			valueCents: 0,
		});
		expect(byId.get(poor as string)).toMatchObject({
			blocked: "What is inside is not worth enough for this gift.",
			valueCents: 0,
		});
		// The player who wrapped it knows what is inside.
		expect(byId.get(own as string)?.valueCents).toBe(900);
		// Sent all the same: the refusal does not name the item either.
		await expect(
			wrapGift(
				santa,
				{ card: "", items: [poor as string], paper: "kraft" },
				NOW
			)
		).rejects.toThrow(`${PRESENT_NAME} is not worth more`);
	});

	test("an item on hold is greyed out, as sending it is refused (#5331)", async () => {
		const { event, players } = await openEvent(3);
		const [santa] = players as [SantaActor];
		const def = await makeItem({ price: 900 });
		const [bought] = await give(santa, def, 1, {
			heldUntil: new Date(Date.now() + 86_400_000),
		});
		const [over] = await give(santa, def, 1, {
			heldUntil: new Date(Date.now() - 86_400_000),
		});
		const list = await listGiftable(santa.userId, event.minItemValueCents);
		const byId = new Map(list.items.map((i) => [i.id, i]));
		expect(byId.get(bought as string)?.blocked).toStartWith("On hold until");
		expect(byId.get(over as string)?.blocked).toBeNull();
		await expect(
			wrapGift(
				santa,
				{ card: "", items: [bought as string], paper: "kraft" },
				NOW
			)
		).rejects.toThrow("On hold until");
	});

	test("a big mixed inventory comes back whole, past any page size", async () => {
		const { event, players } = await openEvent(3);
		const [santa] = players as [SantaActor];
		const types = ["Trail", "Weapon", "Name Tag", "Chest", "Emote", "Badge"];
		const given = await Promise.all(
			types.map(async (type, n) => {
				const def = await makeDef({ price: 600 + n, type });
				return (await give(santa, def, 30)).length;
			})
		);
		const rows = given.reduce((sum, count) => sum + count, 0);
		const list = await listGiftable(santa.userId, event.minItemValueCents);
		expect(rows).toBe(180);
		expect(list.total).toBe(180);
		expect(list.items).toHaveLength(180);
		expect(new Set(list.items.map((i) => i.type))).toEqual(new Set(types));
		expect(list.items.every((i) => i.blocked === null)).toBe(true);
	});

	test("rarity variants and Chemistry Sets are valued like the market cap", async () => {
		const base = await makeDef({ price: 2400 });
		const crafted = await makeDef({ parentId: base, quality: "Holy" });
		const set = await makeDef({ quality: "Holy", type: "Chemistry Set" });
		const loose = await makeDef({ price: 0 });
		const values = await giftValues(await loadGiftDefs([crafted, set, loose]));
		expect(values.get(String(crafted))).toBe(2400);
		expect(values.get(String(set))).toBeGreaterThan(TEST_MIN_CENTS);
		expect(values.get(String(loose))).toBe(0);
	});

	test("an item priced in gems is worth its gems at the site's rate (#233)", async () => {
		const gems = await makeDef({ price: 0 });
		await StoreItemModel.updateOne(
			{ _id: gems },
			{ $set: { currency: "gems", currencyPrice: 100 } }
		);
		const crafted = await makeDef({ parentId: gems, quality: "Holy" });
		const values = await giftValues(await loadGiftDefs([gems, crafted]));
		expect(values.get(String(gems))).toBe(3000);
		expect(values.get(String(crafted))).toBe(3000);
	});

	test("a crafted variant listed as giftable can really be wrapped", async () => {
		const { event, players } = await openEvent(3);
		const [santa] = players as [SantaActor];
		const base = await makeDef({ price: 2400 });
		const crafted = await makeDef({ parentId: base, quality: "Holy" });
		const [row] = await give(santa, crafted);
		const list = await listGiftable(santa.userId, event.minItemValueCents);
		expect(list.items[0]?.blocked).toBeNull();
		expect(
			await codeOf(() =>
				wrapGift(
					santa,
					{ card: "", items: [row as string], paper: "kraft" },
					NOW
				)
			)
		).toBe("OK");
	});

	test("copies on the market or in a game are listed greyed out with where they are", async () => {
		const { event, players } = await openEvent(3);
		const [santa] = players as [SantaActor];
		const def = await makeItem({ price: 900 });
		const [kept] = await give(santa, def);
		const listing = await MarketListingModel.create({
			itemId: def,
			price: 1200,
			sellerId: santa.userId,
			status: "active",
		});
		await MarketListingModel.create({
			itemId: def,
			price: 1200,
			sellerId: santa.userId,
			status: "sold",
		});
		const staked = await BankItemModel.create({
			itemId: def,
			locked: true,
			lockRef: { refId: listing._id, refType: "Coinflip" },
			userId: santa.userId,
		});
		await BankItemModel.create({
			deleted: true,
			itemId: def,
			locked: false,
			userId: santa.userId,
		});
		const list = await listGiftable(santa.userId, event.minItemValueCents);
		expect(list.total).toBe(3);
		const byId = new Map(list.items.map((i) => [i.id, i]));
		expect(byId.get(kept as string)?.blocked).toBeNull();
		expect(byId.get(String(listing._id))?.blocked).toBe(LISTED_REASON);
		expect(byId.get(String(staked._id))?.blocked).toBe(heldReason("Coinflip"));
		expect(byId.get(String(staked._id))?.valueCents).toBe(900);
		expect(heldReason("Something new")).toContain("Held by");
		// Also a prize of the guild, which somebody else gives away (#6339).
		expect(heldReason("Giveaway")).not.toContain("you started");
	});
});

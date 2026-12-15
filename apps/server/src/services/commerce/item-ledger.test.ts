// A player's item ledger: every way a copy reaches or leaves a player (chest,
// shop, gift, staff grant, trade, market, giveaway, coinflip, sell-back,
// delete) is exactly one row in each involved player's ledger, with the
// right group, direction and trade id; private counterparts stay masked for
// the player and are named for staff; the cursor never leaves the player.
import { describe, expect, test } from "bun:test";
import type { ItemLedgerRow } from "@hype/contracts/item-ledger";
import { ItemHistoryModel, mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import {
	actor,
	giveCopy,
	makePlayer,
	makeStoreItem,
	type Player,
	rowIdOf,
	sendTrade,
	setupHistoryDb,
} from "../inventory/history-test-helpers";
import {
	awardHeldItems,
	holdItems,
	releaseHeldItems,
} from "../inventory/holds";
import { deleteItem, sellItem } from "../inventory/items";
import { grantTitanium } from "../inventory/titanium";
import { buyListing, createListing, removeListing } from "../market/listings";
import { acceptOffer } from "../market/trades";
import { listItemLedger } from "./item-ledger";
import { buyGiftCard, buyItem } from "./shop";

setupHistoryDb();

const self = (p: Player) => ({ id: String(p.userId), role: "user" });
const STAFF = { id: String(new mongoose.Types.ObjectId()), role: "admin" };

const ledgerOf = async (p: Player, viewer = self(p)) =>
	(await listItemLedger(String(p.userId), { limit: 100 }, viewer)).items;

/** Rows as "event group direction", sorted: what each path must add exactly once. */
const shapeOf = (rows: ItemLedgerRow[]) =>
	rows.map((r) => `${r.event} ${r.group} ${r.direction}`).sort();

const refOf = (refType: string) => ({
	refId: new mongoose.Types.ObjectId(),
	refType,
});

describe("every ownership path writes one ledger row per player", () => {
	test("chest, shop, gift, staff grant, trade, market, giveaway, coinflip, sell, delete", async () => {
		const ann = await makePlayer("ann", { credits: 10_000 });
		const bob = await makePlayer("bob", { credits: 10_000 });
		const staff = await makePlayer("staff");
		const hat = await makeStoreItem({ price: 1000 });
		const base = await makeStoreItem({ quality: "Legendary" });
		const card = await makeStoreItem({
			function: "Item_Gift5",
			name: "$5 Gift Card",
			price: 500,
		});

		const fromChest = await giveCopy(ann, hat._id);
		await buyItem(ann.userId, String(hat._id), crypto.randomUUID());
		await buyGiftCard(
			ann.userId,
			String(card._id),
			String(bob.userId),
			crypto.randomUUID()
		);
		const granted = await grantTitanium(staff, ann, base._id);

		const offerId = await sendTrade(ann, bob, [fromChest.id]);
		await acceptOffer(actor(bob), offerId);

		const shopCopy = await ItemHistoryModel.findOne({
			origin: "shop",
			toUserId: ann.userId,
		}).lean();
		const shopSerial = shopCopy?.serial ?? 0;
		const listing = await createListing(
			actor(ann),
			await rowIdOf(shopSerial),
			500
		);
		await buyListing(actor(bob), listing.id);

		const giveaway = refOf("Giveaway");
		await withTransaction(async (session) => {
			await holdItems(ann.userId, [granted.inventoryId], giveaway, session);
			await awardHeldItems(giveaway, bob, session);
		});

		const flipped = await giveCopy(bob, hat._id);
		const flip = refOf("Coinflip");
		await withTransaction((session) =>
			holdItems(bob.userId, [flipped.id], flip, session)
		);
		await releaseHeldItems(flip);
		await sellItem(bob, await rowIdOf(flipped.serial));
		await deleteItem(bob, await rowIdOf(fromChest.serial));

		const annRows = await ledgerOf(ann);
		expect(shapeOf(annRows)).toEqual(
			[
				"created gifts none",
				"created rewards in",
				"created shop in",
				"created staff in",
				"traded trades out",
				"listed market none",
				"sold market out",
				"locked rewards none",
				"won rewards out",
			].sort()
		);
		const bobRows = await ledgerOf(bob);
		expect(shapeOf(bobRows)).toEqual(
			[
				"created gifts in",
				"traded trades in",
				"sold market in",
				"won rewards in",
				"created rewards in",
				"locked casino none",
				"unlocked casino none",
				"destroyed shop out",
				"destroyed other out",
			].sort()
		);

		// The trade carries its offer on both sides; nothing else does.
		for (const rows of [annRows, bobRows]) {
			const traded = rows.filter((r) => r.tradeId);
			expect(traded.map((r) => [r.event, r.tradeId])).toEqual([
				["traded", offerId],
			]);
		}
		// Newest first, each row with its copy.
		const times = annRows.map((r) => Date.parse(r.at));
		expect(times).toEqual([...times].sort((a, b) => b - a));
		expect(annRows.find((r) => r.event === "sold")).toMatchObject({
			item: { id: String(hat._id), name: "History Hat" },
			price: 500,
			serial: shopSerial,
		});
		// The buyer of a gift and the granting staff member see what they gave,
		// without it ever being theirs.
		expect(annRows.find((r) => r.origin === "gift")?.to?.name).toBe("bob");
		expect(shapeOf(await ledgerOf(staff))).toEqual(["created staff none"]);
	});

	test("an unlisted copy is two market rows that never leave the seller", async () => {
		const ann = await makePlayer("ann");
		const hat = await makeStoreItem({ price: 1000 });
		const copy = await giveCopy(ann, hat._id);
		const listing = await createListing(actor(ann), copy.id, 700);
		await removeListing(actor(ann), listing.id);
		expect(shapeOf(await ledgerOf(ann))).toEqual(
			[
				"created rewards in",
				"listed market none",
				"unlisted market none",
			].sort()
		);
	});
});

describe("filters and paging", () => {
	test("kind, dates and the cursor stay inside one player's entries", async () => {
		const ann = await makePlayer("ann", { credits: 10_000 });
		const bob = await makePlayer("bob");
		const hat = await makeStoreItem({ price: 1000 });
		await Promise.all(
			[ann, ann, ann, bob, bob, bob].map((p) => giveCopy(p, hat._id))
		);
		await buyItem(ann.userId, String(hat._id), crypto.randomUUID());

		const shop = await listItemLedger(
			String(ann.userId),
			{ kind: "shop", limit: 10 },
			self(ann)
		);
		expect(shop.items.map((r) => r.group)).toEqual(["shop"]);

		const seen: string[] = [];
		let cursor: string | undefined;
		do {
			// biome-ignore lint/performance/noAwaitInLoops: pages follow each other through the cursor
			const page = await listItemLedger(
				String(ann.userId),
				{ cursor, limit: 2 },
				self(ann)
			);
			seen.push(...page.items.map((r) => r.id));
			cursor = page.nextCursor ?? undefined;
		} while (cursor);
		expect(seen).toHaveLength(4);
		expect(new Set(seen).size).toBe(4);

		// A cursor taken from Bob's ledger pages Ann's entries, never Bob's.
		const bobPage = await listItemLedger(
			String(bob.userId),
			{ limit: 1 },
			self(bob)
		);
		const crossed = await listItemLedger(
			String(ann.userId),
			{ cursor: bobPage.nextCursor ?? undefined, limit: 10 },
			self(ann)
		);
		const annIds = new Set(seen);
		expect(crossed.items.every((r) => annIds.has(r.id))).toBe(true);

		const future = new Date(Date.now() + 60_000);
		const none = await listItemLedger(
			String(ann.userId),
			{ from: future, limit: 10 },
			self(ann)
		);
		expect(none.items).toEqual([]);
		await expect(
			listItemLedger(
				String(ann.userId),
				{ from: future, limit: 10, to: new Date() },
				self(ann)
			)
		).rejects.toMatchObject({ code: "INVALID_RANGE", status: 400 });
	});
});

describe("privacy", () => {
	test("a private counterpart is masked for the player and named for staff", async () => {
		const ann = await makePlayer("ann");
		const hidden = await makePlayer("hidden", { privateProfile: true });
		const staff = await makePlayer("granter");
		const hat = await makeStoreItem();
		const base = await makeStoreItem({ quality: "Legendary" });
		const copy = await giveCopy(ann, hat._id);
		const offerId = await sendTrade(ann, hidden, [copy.id]);
		await acceptOffer(actor(hidden), offerId);
		await grantTitanium(staff, ann, base._id);

		const own = await ledgerOf(ann);
		const traded = own.find((r) => r.event === "traded");
		expect(traded?.to).toMatchObject({
			name: "A private player",
			private: true,
			steamId: null,
		});
		expect(traded?.staff).toBeNull();
		expect(traded?.tradeId).toBe(offerId);
		const grant = own.find((r) => r.origin === "staff");
		expect(grant?.actor).toBeNull();

		const seenByStaff = await ledgerOf(ann, STAFF);
		const named = seenByStaff.find((r) => r.event === "traded");
		expect(named?.to).toMatchObject({ name: "hidden", private: true });
		expect(named?.staff).toMatchObject({
			refId: offerId,
			refType: "TradeOffer",
		});
		const staffGrant = seenByStaff.find((r) => r.origin === "staff");
		expect(staffGrant?.actor?.name).toBe("granter");
	});
});

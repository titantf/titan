// Money and items are never counted twice. A trade of an item plus credits
// and a market sale each give every side exactly one currency row per
// currency moved (the wallet ledger, ./ledger.ts) and exactly one item row
// per copy moved (the item ledger, ./item-ledger.ts); the item ledger holds
// no currency and the wallet ledger no item moves; paging the item ledger
// returns every entry of the player once, and the copies a player holds are
// the ones in minus the ones out.
import { describe, expect, test } from "bun:test";
import type { ItemLedgerRow } from "@hype/contracts/item-ledger";
import type { LedgerItem } from "@hype/contracts/ledger";
import { InventoryItemModel, ItemHistoryModel } from "@hype/db";

import {
	actor,
	giveCopy,
	makePlayer,
	makeStoreItem,
	type Player,
	rowIdOf,
	setupHistoryDb,
} from "../inventory/history-test-helpers";
import { buyListing, createListing } from "../market/listings";
import { getOrCreateSecret } from "../market/trade-partner";
import { acceptOffer, sendOffer } from "../market/trades";
import { listItemLedger } from "./item-ledger";
import { listLedger } from "./ledger";

setupHistoryDb();

const self = (p: Player) => ({ id: String(p.userId), role: "user" });

/** Every item ledger row of a player, paged two at a time. */
async function allItemRows(p: Player): Promise<ItemLedgerRow[]> {
	const rows: ItemLedgerRow[] = [];
	let cursor: string | undefined;
	do {
		// biome-ignore lint/performance/noAwaitInLoops: pages follow each other through the cursor
		const page = await listItemLedger(
			String(p.userId),
			{ cursor, limit: 2 },
			self(p)
		);
		rows.push(...page.items);
		cursor = page.nextCursor ?? undefined;
	} while (cursor);
	return rows;
}

/** The wallet rows of a player that a trade or a market sale wrote. */
async function moneyRows(p: Player): Promise<LedgerItem[]> {
	const page = await listLedger(String(p.userId), { limit: 100 });
	return page.items.filter(
		(r) => r.reason.startsWith("trade.") || r.reason.startsWith("market.")
	);
}

describe("money and items are never double-counted", () => {
	test("a trade of an item plus credits, then a market sale", async () => {
		const ann = await makePlayer("ann", { credits: 5000 });
		const bob = await makePlayer("bob", { credits: 5000 });
		const cat = await makePlayer("cat", { credits: 5000 });
		const hat = await makeStoreItem({ price: 1000 });
		const cap = await makeStoreItem({ name: "History Cap", price: 800 });
		const traded = await giveCopy(ann, hat._id);
		const kept = await giveCopy(ann, cap._id);

		// Ann gives Bob the hat and 300 credits in one offer.
		const offer = await sendOffer(actor(ann), {
			message: "",
			myCredits: 300,
			myGems: 0,
			myItems: [traded.id],
			partner: String(bob.userId),
			secret: await getOrCreateSecret(bob.userId),
			theirCredits: 0,
			theirGems: 0,
			theirItems: [],
		});
		await acceptOffer(actor(bob), offer.id);

		// Bob sells the hat to Cat on the market.
		const listing = await createListing(
			actor(bob),
			await rowIdOf(traded.serial),
			600
		);
		await buyListing(actor(cat), listing.id);

		// Currency: one row per side per move, never an item.
		const annMoney = await moneyRows(ann);
		expect(annMoney.map((r) => [r.reason, r.currency, r.delta])).toEqual([
			["trade.give", "credits", -300],
		]);
		const bobMoney = await moneyRows(bob);
		expect(
			bobMoney
				.filter((r) => r.reason.startsWith("trade."))
				.map((r) => [r.reason, r.currency, r.delta])
		).toEqual([["trade.receive", "credits", 300]]);
		const payout = bobMoney.filter((r) => r.reason === "market.listing.buy");
		expect(payout).toHaveLength(1);
		expect(payout[0]?.delta).toBeGreaterThan(0);
		expect(payout[0]?.delta).toBeLessThanOrEqual(600);
		const catMoney = await moneyRows(cat);
		expect(catMoney.map((r) => [r.reason, r.currency, r.delta])).toEqual([
			["market.listing.buy", "credits", -600],
		]);

		// Items: one row per side per copy moved, newest first, no duplicates.
		const annItems = await allItemRows(ann);
		const bobItems = await allItemRows(bob);
		const catItems = await allItemRows(cat);
		const shape = (rows: ItemLedgerRow[]) =>
			rows.map((r) => `${r.event} ${r.serial} ${r.direction}`);
		expect(shape(annItems).sort()).toEqual(
			[
				`created ${traded.serial} in`,
				`created ${kept.serial} in`,
				`traded ${traded.serial} out`,
			].sort()
		);
		expect(shape(bobItems).sort()).toEqual(
			[
				`traded ${traded.serial} in`,
				`listed ${traded.serial} none`,
				`sold ${traded.serial} out`,
			].sort()
		);
		expect(shape(catItems)).toEqual([`sold ${traded.serial} in`]);
		for (const rows of [annItems, bobItems, catItems]) {
			expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
		}

		// Every entry a player is part of is in their ledger exactly once.
		for (const [p, rows] of [
			[ann, annItems],
			[bob, bobItems],
			[cat, catItems],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one player at a time keeps failures readable
			const entries = await ItemHistoryModel.countDocuments({
				userIds: p.userId,
			});
			expect(rows).toHaveLength(entries);
			const held = await InventoryItemModel.countDocuments({
				userId: p.userId,
			});
			const net =
				rows.filter((r) => r.direction === "in").length -
				rows.filter((r) => r.direction === "out").length;
			expect(net).toBe(held);
		}

		// The sale carries its price once, on the item row, not as money there.
		const [sale] = catItems;
		expect(sale).toMatchObject({ group: "market", price: 600 });
		expect(sale?.tradeId).toBeNull();
	});
});

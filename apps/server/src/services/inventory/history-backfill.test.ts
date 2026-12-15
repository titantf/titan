// The item history backfill (src/scripts/backfill-item-history.ts, run by
// hand): copies older than the log get a serial and a "first seen" entry,
// accepted trades and imported sales that link up to today's owner become
// past steps (and so rows of each player's item ledger), a chain that does
// not link up is left out, pending offers learn their serials, and a second
// run changes nothing.
import { describe, expect, test } from "bun:test";
import {
	InventoryItemModel,
	ItemHistoryModel,
	MarketListingModel,
	TradeItemModel,
	TradeOfferModel,
} from "@hype/db";

import { listItemLedger } from "../commerce/item-ledger";
import { backfillItemHistory } from "./history-backfill";
import {
	entriesOf,
	makePlayer,
	makeStoreItem,
	type Oid,
	type Player,
	setupHistoryDb,
} from "./history-test-helpers";

setupHistoryDb();

const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY);

/** An inventory row from before the log: no serial, no history. */
const oldRow = (
	owner: Player,
	itemId: Oid,
	extra: Record<string, unknown> = {}
) =>
	InventoryItemModel.create({
		itemId,
		steamId: owner.steamId,
		userId: owner.userId,
		...extra,
	});

/** An accepted trade of `rowId` from `from` to `to`, `days` ago. */
async function pastTrade(from: Player, to: Player, rowId: Oid, days: number) {
	const offer = await TradeOfferModel.create({
		endedAt: daysAgo(days),
		partnerId: to.userId,
		senderId: from.userId,
		status: "accepted",
	});
	const row = await InventoryItemModel.findById(rowId).lean();
	await TradeItemModel.create({
		inventoryItemId: rowId,
		itemId: row?.itemId,
		ownerId: from.userId,
		tradeId: offer._id,
	});
	return offer;
}

const serialOf = async (rowId: Oid) =>
	(await InventoryItemModel.findById(rowId).lean())?.serial ?? 0;

describe("backfillItemHistory", () => {
	test("numbers old copies, recovers certain steps and is idempotent", async () => {
		const ann = await makePlayer("ann");
		const bob = await makePlayer("bob");
		const cat = await makePlayer("cat");
		const hat = await makeStoreItem();

		const untouched = await oldRow(ann, hat._id);
		const traded = await oldRow(bob, hat._id);
		const offer = await pastTrade(ann, bob, traded._id, 5);
		// The trade says ann gave it to bob, but cat holds it: not certain.
		const broken = await oldRow(cat, hat._id);
		await pastTrade(ann, bob, broken._id, 4);
		// An imported row bought on the market keeps its legacy id.
		const imported = await oldRow(bob, hat._id, { legacyId: 9001 });
		await MarketListingModel.create({
			buyerId: bob.userId,
			closedAt: daysAgo(3),
			itemId: hat._id,
			price: 750,
			sellerId: ann.userId,
			snapshot: { legacyId: 9001 },
			status: "sold",
		});
		// A pending offer naming an old row learns the row's serial.
		const pending = await TradeOfferModel.create({
			partnerId: bob.userId,
			senderId: ann.userId,
			status: "pending",
		});
		const offered = await TradeItemModel.create({
			inventoryItemId: untouched._id,
			itemId: hat._id,
			ownerId: ann.userId,
			tradeId: pending._id,
		});

		const report = await backfillItemHistory({ batch: 2 });
		expect(report).toEqual({
			heldRows: 0,
			inventoryRows: 4,
			listings: 0,
			recoveredSteps: 2,
			skippedSteps: 1,
			tradeItemsLinked: 1,
		});

		const plain = await entriesOf(await serialOf(untouched._id));
		expect(plain).toHaveLength(1);
		expect(plain[0]).toMatchObject({
			event: "created",
			origin: "unknown",
			recorded: false,
		});
		expect(String(plain[0]?.holderId)).toBe(String(ann.userId));

		const moved = await entriesOf(await serialOf(traded._id));
		expect(moved.map((e) => e.event)).toEqual(["created", "traded"]);
		expect(String(moved[0]?.holderId)).toBe(String(ann.userId));
		expect(moved[1]).toMatchObject({
			refId: String(offer._id),
			refType: "TradeOffer",
		});
		expect(String(moved[1]?.toUserId)).toBe(String(bob.userId));

		const uncertain = await entriesOf(await serialOf(broken._id));
		expect(uncertain.map((e) => e.event)).toEqual(["created"]);
		expect(String(uncertain[0]?.holderId)).toBe(String(cat.userId));

		const sold = await entriesOf(await serialOf(imported._id));
		expect(sold.map((e) => e.event)).toEqual(["created", "sold"]);
		expect(sold[1]).toMatchObject({ price: 750, via: "listing" });

		expect((await TradeItemModel.findById(offered._id).lean())?.serial).toBe(
			await serialOf(untouched._id)
		);

		// The recovered trade is a row of both players' item ledgers.
		const bobLedger = await listItemLedger(
			String(bob.userId),
			{ kind: "trades", limit: 10 },
			{ id: String(bob.userId), role: "user" }
		);
		expect(bobLedger.items.map((r) => [r.direction, r.tradeId])).toEqual([
			["in", String(offer._id)],
		]);

		const entries = await ItemHistoryModel.countDocuments({});
		expect(await backfillItemHistory()).toEqual({
			heldRows: 0,
			inventoryRows: 0,
			listings: 0,
			recoveredSteps: 0,
			skippedSteps: 0,
			tradeItemsLinked: 0,
		});
		expect(await ItemHistoryModel.countDocuments({})).toBe(entries);
	});
});

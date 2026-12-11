// One-off, idempotent backfill of the item history for copies that existed
// before it (run by src/scripts/backfill-item-history.ts; safe to run twice
// and next to live traffic: every batch re-checks "still no serial" inside
// its transaction, and a live move of an unnumbered copy adopts it itself).
//
// What it can recover:
//   - every inventory row, held row (a copy a game holds) and active market listing
//     gets a serial and a first entry "in this inventory since <date>",
//     marked `recorded: false` (earlier history was not recorded);
//   - accepted trade offers of an inventory row: a trade keeps the row id, so
//     TradeItem.inventoryItemId names the copy with certainty;
//   - sold market listings of an imported row: the buyer's row kept the
//     legacy instance id, which names the copy with certainty.
// What it cannot: how a copy was created, sales of rows without a legacy id
// (a sale re-created the row under a new id), deposits into the old bank,
// games, and anything about copies that were used or destroyed. A chain of
// steps that does not link up to the current owner is not written at all
// (counted in `skippedSteps`): nothing is guessed.
import type { mongoose } from "@hype/db";
import {
	BankItemModel,
	InventoryItemModel,
	MarketListingModel,
	TradeItemModel,
	TradeOfferModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import type { InventoryRowLean } from "./item-gateway";
import {
	adoptHeldRows,
	adoptInventoryRows,
	adoptListedCopies,
} from "./item-gateway-adopt";
import type { PastStep } from "./item-history";

type ObjectId = mongoose.Types.ObjectId;

export interface BackfillReport {
	heldRows: number;
	inventoryRows: number;
	listings: number;
	/** Past sales and trades written (matched with certainty). */
	recoveredSteps: number;
	/** Past sales and trades left out because their chain did not link up. */
	skippedSteps: number;
	/** Pending trade offers' items that now link to a history. */
	tradeItemsLinked: number;
}

export interface BackfillOptions {
	batch?: number;
	log?: (message: string, data?: Record<string, unknown>) => void;
	signal?: AbortSignal;
}

interface IdRow {
	_id: ObjectId;
}

/** Walk a collection once in _id order, `batch` unnumbered rows at a time. */
async function eachBatch(
	read: (after: ObjectId | null, limit: number) => Promise<IdRow[]>,
	handle: (ids: ObjectId[]) => Promise<void>,
	{ batch = 500, signal }: BackfillOptions
): Promise<void> {
	let after: ObjectId | null = null;
	for (;;) {
		if (signal?.aborted) {
			return;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one batch (one transaction) at a time
		const rows = await read(after, batch);
		if (rows.length === 0) {
			return;
		}
		await handle(rows.map((row) => row._id));
		after = rows.at(-1)?._id ?? null;
		if (rows.length < batch) {
			return;
		}
	}
}

const afterId = (after: ObjectId | null) =>
	after ? { _id: { $gt: after } } : {};

/** Accepted trades of these inventory rows, as steps per row id. */
async function tradeSteps(ids: ObjectId[]): Promise<Map<string, PastStep[]>> {
	const items = await TradeItemModel.find(
		{ inventoryItemId: { $in: ids } },
		{ inventoryItemId: 1, ownerId: 1, tradeId: 1 }
	).lean<
		{ inventoryItemId: ObjectId; ownerId: ObjectId; tradeId: ObjectId }[]
	>();
	if (items.length === 0) {
		return new Map();
	}
	const offers = await TradeOfferModel.find(
		{ _id: { $in: items.map((i) => i.tradeId) }, status: "accepted" },
		{ endedAt: 1, partnerId: 1, senderId: 1 }
	).lean<
		{ _id: ObjectId; endedAt?: Date; partnerId: ObjectId; senderId: ObjectId }[]
	>();
	const offerById = new Map(offers.map((o) => [String(o._id), o]));
	const steps = new Map<string, PastStep[]>();
	for (const item of items) {
		const offer = offerById.get(String(item.tradeId));
		if (!offer?.endedAt) {
			continue;
		}
		const fromSender = String(item.ownerId) === String(offer.senderId);
		const key = String(item.inventoryItemId);
		steps.set(key, [
			...(steps.get(key) ?? []),
			{
				at: offer.endedAt,
				event: "traded",
				fromUserId: item.ownerId,
				ref: { id: offer._id, type: "TradeOffer" },
				toUserId: fromSender ? offer.partnerId : offer.senderId,
			},
		]);
	}
	return steps;
}

/** Sold listings of imported rows, as steps per legacy instance id. */
async function saleSteps(
	legacyIds: (number | string)[]
): Promise<Map<string, PastStep[]>> {
	if (legacyIds.length === 0) {
		return new Map();
	}
	const sold = await MarketListingModel.find(
		{ "snapshot.legacyId": { $in: legacyIds }, status: "sold" },
		{ buyerId: 1, closedAt: 1, price: 1, sellerId: 1, snapshot: 1 }
	).lean<
		{
			_id: ObjectId;
			buyerId?: ObjectId;
			closedAt?: Date;
			price: number;
			sellerId: ObjectId;
			snapshot?: { legacyId?: number | string };
		}[]
	>();
	const steps = new Map<string, PastStep[]>();
	for (const listing of sold) {
		if (!(listing.buyerId && listing.closedAt)) {
			continue;
		}
		const key = String(listing.snapshot?.legacyId);
		steps.set(key, [
			...(steps.get(key) ?? []),
			{
				at: listing.closedAt,
				event: "sold",
				fromUserId: listing.sellerId,
				price: listing.price,
				ref: { id: listing._id, type: "MarketListing" },
				toUserId: listing.buyerId,
				via: "listing",
			},
		]);
	}
	return steps;
}

/** Steps in time order when they link up and end at `owner`; otherwise null. */
export function certainChain(
	steps: readonly PastStep[],
	owner: ObjectId | string
): PastStep[] | null {
	const chain = [...steps].sort((a, b) => a.at.getTime() - b.at.getTime());
	for (const [i, step] of chain.entries()) {
		const next = chain[i + 1];
		const lands = next ? next.fromUserId : owner;
		if (String(step.toUserId) !== String(lands)) {
			return null;
		}
	}
	return chain;
}

async function backfillInventory(
	report: BackfillReport,
	options: BackfillOptions
): Promise<void> {
	// Sold listings are only worth reading when one kept a legacy instance id.
	const legacySales = Boolean(
		await MarketListingModel.exists({
			"snapshot.legacyId": { $exists: true },
			status: "sold",
		})
	);
	await eachBatch(
		(after, limit) =>
			InventoryItemModel.find(
				{ ...afterId(after), serial: { $exists: false } },
				{ _id: 1, legacyId: 1 }
			)
				.sort({ _id: 1 })
				.limit(limit)
				.lean<IdRow[]>(),
		async (ids) => {
			const legacy = legacySales
				? await InventoryItemModel.find(
						{ _id: { $in: ids }, legacyId: { $exists: true } },
						{ legacyId: 1 }
					).lean<{ legacyId: number | string }[]>()
				: [];
			const [trades, sales] = await Promise.all([
				tradeSteps(ids),
				saleSteps(legacy.map((row) => row.legacyId)),
			]);
			let recovered = 0;
			let skipped = 0;
			const stepsFor = (row: InventoryRowLean): PastStep[] => {
				const known = [
					...(trades.get(String(row._id)) ?? []),
					...(row.legacyId === undefined || row.legacyId === null
						? []
						: (sales.get(String(row.legacyId)) ?? [])),
				];
				const chain = certainChain(known, row.userId);
				if (!chain) {
					skipped += known.length;
					return [];
				}
				recovered += chain.length;
				return chain;
			};
			const adopted = await withTransaction((session) => {
				// A retried transaction counts its steps again from zero.
				recovered = 0;
				skipped = 0;
				return adoptInventoryRows(ids, stepsFor, session);
			});
			report.inventoryRows += adopted;
			report.recoveredSteps += recovered;
			report.skippedSteps += skipped;
		},
		options
	);
}

/** Give pending offers' items the serial of the row they name. */
async function linkPendingTradeItems(): Promise<number> {
	const pending = await TradeOfferModel.find(
		{ status: "pending" },
		{ _id: 1 }
	).lean<IdRow[]>();
	const items = await TradeItemModel.find(
		{ serial: { $exists: false }, tradeId: { $in: pending.map((o) => o._id) } },
		{ inventoryItemId: 1 }
	).lean<{ _id: ObjectId; inventoryItemId: ObjectId }[]>();
	if (items.length === 0) {
		return 0;
	}
	const rows = await InventoryItemModel.find(
		{ _id: { $in: items.map((i) => i.inventoryItemId) }, serial: { $gt: 0 } },
		{ serial: 1 }
	).lean<{ _id: ObjectId; serial: number }[]>();
	const serialOf = new Map(rows.map((row) => [String(row._id), row.serial]));
	const ops = items.flatMap((item) => {
		const serial = serialOf.get(String(item.inventoryItemId));
		return serial
			? [
					{
						updateOne: {
							filter: { _id: item._id },
							update: { $set: { serial } },
						},
					},
				]
			: [];
	});
	if (ops.length > 0) {
		await TradeItemModel.bulkWrite(ops);
	}
	return ops.length;
}

/** Run the whole backfill. Returns what it did (all zero on a second run). */
export async function backfillItemHistory(
	options: BackfillOptions = {}
): Promise<BackfillReport> {
	const report: BackfillReport = {
		heldRows: 0,
		inventoryRows: 0,
		listings: 0,
		recoveredSteps: 0,
		skippedSteps: 0,
		tradeItemsLinked: 0,
	};
	await backfillInventory(report, options);
	options.log?.("inventory rows done", { ...report });
	await eachBatch(
		(after, limit) =>
			BankItemModel.find(
				{ ...afterId(after), deleted: false, serial: { $exists: false } },
				{ _id: 1 }
			)
				.sort({ _id: 1 })
				.limit(limit)
				.lean<IdRow[]>(),
		async (ids) => {
			report.heldRows += await withTransaction((session) =>
				adoptHeldRows(ids, session)
			);
		},
		options
	);
	await eachBatch(
		(after, limit) =>
			MarketListingModel.find(
				{
					...afterId(after),
					"snapshot.serial": { $exists: false },
					status: "active",
				},
				{ _id: 1 }
			)
				.sort({ _id: 1 })
				.limit(limit)
				.lean<IdRow[]>(),
		async (ids) => {
			report.listings += await withTransaction((session) =>
				adoptListedCopies(ids, session)
			);
		},
		options
	);
	report.tradeItemsLinked = await linkPendingTradeItems();
	options.log?.("backfill done", { ...report });
	return report;
}

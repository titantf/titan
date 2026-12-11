// The live item counter (owner seq 2119: "Live Item Id & Item Count Counter
// stat ... in ecosystem for public see").
//
// Latest item id: the newest serial (`ItemCounter { _id: "serial" }`, handed
// out by `reserveSerials` in ./item-history.ts, which every grant reaches
// through the item gateway). Before the first serial on a database the counter
// starts once at the highest legacy item id plus the copies created since the
// import (`$max`: it never goes down), so the public number continues the
// numbering players know from the old site. `reserveSerials` awaits
// `ensureItemCounter` first, so the baseline is in place before any number.
import {
	BankItemModel,
	InventoryItemModel,
	ITEM_SERIAL_COUNTER,
	ItemCounterModel,
	MarketListingModel,
} from "@hype/db";

let started: Promise<void> | null = null;

/** Reads and writes here never join an ambient transaction. */
const OUTSIDE = { session: undefined } as const;

const maxOf = async (
	model: typeof InventoryItemModel | typeof BankItemModel,
	field: string
): Promise<number> => {
	// The driver collection: no ambient transaction, one row by index order.
	const row = await model.collection.findOne(
		{ [field]: { $type: "number" } },
		{ projection: { [field]: 1 }, sort: { [field]: -1 } }
	);
	const value: unknown = row?.[field];
	return typeof value === "number" && Number.isSafeInteger(value) ? value : 0;
};

/** Where the counter starts on a database that has none yet. */
export async function itemCounterBaseline(): Promise<number> {
	const [legacyInventory, legacyBank, newRows] = await Promise.all([
		maxOf(InventoryItemModel, "legacyId"),
		maxOf(BankItemModel, "sourceInventoryLegacyId"),
		InventoryItemModel.countDocuments(
			{ legacyId: { $exists: false } },
			OUTSIDE
		),
	]);
	return Math.max(legacyInventory, legacyBank) + newRows;
}

/** Start the counter once per process (no-op when it exists). */
export function ensureItemCounter(): Promise<void> {
	started ??= (async () => {
		const exists = await ItemCounterModel.exists({
			_id: ITEM_SERIAL_COUNTER,
		}).session(null);
		if (exists) {
			return;
		}
		const baseline = await itemCounterBaseline();
		try {
			await ItemCounterModel.collection.updateOne(
				{ _id: ITEM_SERIAL_COUNTER } as never,
				{ $max: { seq: baseline } },
				{ upsert: true }
			);
		} catch {
			// Another process created it first: theirs stands.
		}
	})().catch((error: unknown) => {
		started = null;
		throw error;
	});
	return started;
}

/** Forget the per-process start (tests that clear the database). */
export function resetItemCounterCache(): void {
	started = null;
}

export interface ItemCount {
	/** When these numbers were read (ISO). */
	at: string;
	/** Number of the newest item ever created (0 before the first). */
	latestId: number;
	/**
	 * Items that exist now: every inventory copy, every banked copy (escrow,
	 * giveaways) and every copy listed on the Black Market (a listed copy
	 * leaves the inventory until it is bought or taken back).
	 */
	total: number;
}

/** Items in existence and the newest item number (the public counter). */
export async function readItemCount(): Promise<ItemCount> {
	await ensureItemCounter();
	const [inventory, banked, listed, counter] = await Promise.all([
		// Collection metadata: no scan of millions of rows every few seconds.
		InventoryItemModel.estimatedDocumentCount(),
		BankItemModel.countDocuments({ deleted: false }),
		MarketListingModel.countDocuments({ status: "active" }),
		ItemCounterModel.findById(ITEM_SERIAL_COUNTER).lean(),
	]);
	return {
		at: new Date().toISOString(),
		latestId: counter?.seq ?? 0,
		total: inventory + banked + listed,
	};
}

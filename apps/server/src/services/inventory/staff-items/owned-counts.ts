// How many copies of an item players hold, for the staff Items list (#2182).
//
// Counted from `InventoryItem` rows (sum of `quantity`, which is 1 for every
// row the site writes) over the { itemId, userId, quantity } index. The most
// held items have hundreds of thousands of rows, so a count per page view made
// every search, filter and page wait more than a second. This process keeps
// each count: OWNED_FRESH_MS long it is the answer, up to OWNED_MAX_AGE_MS it
// still is while a new count runs, and after that the list waits for the new
// one. The page of one item keeps its count for a minute (./facts.ts ownedKept).
import { InventoryItemModel, type mongoose } from "@hype/db";

type ObjectId = mongoose.Types.ObjectId;

export const OWNED_FRESH_MS = 5 * 60_000;
export const OWNED_MAX_AGE_MS = 60 * 60_000;

/** Copies of a `$group` over inventory rows. */
export const copies = { $sum: { $ifNull: ["$quantity", 1] } };

interface CountRow {
	_id: ObjectId;
	n: number;
}

const counts = new Map<string, { at: number; n: number }>();
/** Items a background count is running for. */
const counting = new Set<string>();

let totals: { at: number; byItem: Map<string, number> } | null = null;
let totalsLoad: Promise<Map<string, number>> | null = null;

async function countNow(itemIds: readonly ObjectId[]): Promise<void> {
	const rows = await InventoryItemModel.aggregate<CountRow>([
		{ $match: { itemId: { $in: [...itemIds] } } },
		{ $group: { _id: "$itemId", n: copies } },
	]);
	const found = new Map(rows.map((row) => [String(row._id), row.n]));
	const at = Date.now();
	for (const itemId of itemIds) {
		const id = String(itemId);
		counts.set(id, { at, n: found.get(id) ?? 0 });
	}
}

function countLater(itemIds: readonly ObjectId[]): void {
	const ids = itemIds.map(String);
	for (const id of ids) {
		counting.add(id);
	}
	countNow(itemIds)
		// The old count stays the answer; the next view tries again.
		.catch(() => undefined)
		.finally(() => {
			for (const id of ids) {
				counting.delete(id);
			}
		});
}

/** Copies in backpacks per item id, for the items of one page. */
export async function ownedByItem(
	itemIds: readonly ObjectId[]
): Promise<Map<string, number>> {
	const now = Date.now();
	const ageOf = (itemId: ObjectId) =>
		now - (counts.get(String(itemId))?.at ?? 0);
	const missing = itemIds.filter((id) => ageOf(id) >= OWNED_MAX_AGE_MS);
	const old = itemIds.filter(
		(id) =>
			ageOf(id) >= OWNED_FRESH_MS &&
			ageOf(id) < OWNED_MAX_AGE_MS &&
			!counting.has(String(id))
	);
	if (old.length > 0) {
		countLater(old);
	}
	if (missing.length > 0) {
		await countNow(missing);
	}
	return new Map(
		itemIds.map((id) => [String(id), counts.get(String(id))?.n ?? 0])
	);
}

function loadTotals(): Promise<Map<string, number>> {
	totalsLoad ??= InventoryItemModel.aggregate<CountRow>([
		{ $group: { _id: "$itemId", n: copies } },
	])
		.then((rows) => {
			const byItem = new Map(rows.map((row) => [String(row._id), row.n]));
			totals = { at: Date.now(), byItem };
			return byItem;
		})
		.finally(() => {
			totalsLoad = null;
		});
	return totalsLoad;
}

/**
 * Copies per item over the whole inventory, for the "Most owned" order, which
 * cannot sort on a live count. The same ages as the counts of a page.
 */
export function ownedTotalsCached(): Promise<Map<string, number>> {
	const age = totals ? Date.now() - totals.at : Number.POSITIVE_INFINITY;
	if (!totals || age >= OWNED_MAX_AGE_MS) {
		return loadTotals();
	}
	if (age >= OWNED_FRESH_MS) {
		// The old order stays the answer; the next view tries again.
		loadTotals().catch(() => undefined);
	}
	return Promise.resolve(totals.byItem);
}

/** Forget every count (tests). */
export function clearOwnedCounts(): void {
	counts.clear();
	totals = null;
}

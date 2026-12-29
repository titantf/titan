// bun test apps/server/src/services/stats/richest-reads.test.ts
// What the hourly Richest job reads (#1459): items of the same price are one
// read and one row per player, from the index alone, with the same values as
// one read per item.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { InventoryItemModel, mongoose, StoreItemModel } from "@hype/db";

import { testDatabaseUrl } from "../../testing/db";
import { readsOn } from "../../testing/plan-checks";
import { type ProfiledOp, profileReads } from "../../testing/profiler";
import { allItemValues } from "./richest-leaderboard";

const { ObjectId } = mongoose.Types;

const OWNERS = 50;
/** Items per price: 101 with a price, and three that are free. */
const ITEMS_AT: [price: number, items: number][] = [
	[0, 3],
	[250, 1],
	[500, 60],
	[1500, 40],
];
/** At most 25 items a read: 1 + 3 + 2. */
const READS = 6;
/** MongoDB may leave a read out of its profile: a miss is measured again. */
const MEASURE_AGAIN = { retry: 2 };

const items = ITEMS_AT.flatMap(([price, count]) =>
	Array.from({ length: count }, (_, i) => ({
		_id: new ObjectId(),
		name: `${price}-${i}`,
		price,
	}))
);
const priced = items.filter((item) => item.price > 0);
const owners = Array.from({ length: OWNERS }, () => new ObjectId());

beforeAll(async () => {
	// A profiled suite has a database of its own (testing/db.ts).
	await mongoose.connect(testDatabaseUrl("richest_reads"), {
		autoIndex: false,
	});
	await Promise.all(
		[InventoryItemModel, StoreItemModel].map((model) =>
			model.createCollection().then(() => model.syncIndexes())
		)
	);
	await StoreItemModel.collection.insertMany(items);
	// Everybody owns every item, some of them in two rows.
	await InventoryItemModel.collection.insertMany(
		owners.flatMap((userId, o) =>
			items.flatMap((item, i) => [
				{ itemId: item._id, quantity: 1 + ((o + i) % 3), userId },
				...(i % 10 === 0 ? [{ itemId: item._id, quantity: 2, userId }] : []),
			])
		)
	);
}, 120_000);

afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
}, 60_000);

/** One read per item, as the job did it before. */
async function valuesItemByItem(): Promise<Map<string, number>> {
	const values = new Map<string, number>();
	for (const item of priced) {
		// biome-ignore lint/performance/noAwaitInLoops: the reads that are counted
		const rows = await InventoryItemModel.aggregate<{
			_id: mongoose.Types.ObjectId;
			quantity: number;
		}>([
			{ $match: { itemId: item._id } },
			{ $group: { _id: "$userId", quantity: { $sum: "$quantity" } } },
		]);
		for (const row of rows) {
			const id = String(row._id);
			values.set(id, (values.get(id) ?? 0) + row.quantity * item.price);
		}
	}
	return values;
}

const inventoryReads = (ops: ProfiledOp[]) =>
	readsOn(ops, InventoryItemModel.collection.name);

const rowsOf = (ops: ProfiledOp[]): number =>
	ops.reduce((sum, op) => sum + Number(op.nreturned ?? 0), 0);

/** The reads and their result; run again while the profiler missed some. */
const measure = async (
	read: () => Promise<Map<string, number>>,
	reads: number
) => {
	const { ops, result } = await profileReads(
		read,
		{ op: "command" },
		(kept) => inventoryReads(kept).length >= reads
	);
	return { reads: inventoryReads(ops), values: result };
};

test(
	"one read and one row per player for items of the same price",
	async () => {
		const before = await measure(valuesItemByItem, priced.length);
		const after = await measure(() => allItemValues(), READS);

		expect(after.values.size).toBe(OWNERS);
		expect(Object.fromEntries(after.values)).toEqual(
			Object.fromEntries(before.values)
		);

		expect(before.reads).toHaveLength(priced.length);
		expect(rowsOf(before.reads)).toBe(priced.length * OWNERS);
		expect(after.reads).toHaveLength(READS);
		expect(rowsOf(after.reads)).toBe(READS * OWNERS);
		for (const op of after.reads) {
			// Answered by {itemId, userId, quantity}: no copy is opened.
			expect(op.planSummary ?? "").toContain("IXSCAN");
			expect(op.docsExamined ?? 0).toBe(0);
		}
	},
	MEASURE_AGAIN
);

// Reading the id fields of changed documents: from the change, the cache or
// one read per collection.
import { describe, expect, test } from "bun:test";

import type { ChangeEvent } from "../../lib/change-stream";
import {
	idOf,
	keyOf,
	type LiveDoc,
	LiveDocResolver,
	type LiveRoute,
	specsOf,
} from "./mapper";
import { oid } from "./test-helpers";

const routes: LiveRoute[] = [
	{
		collection: "orders",
		hints: (doc) => [{ topic: "orders", users: [idOf(doc, "userId")] }],
		name: "orders",
		needs: ["userId"],
		operations: ["insert", "update", "delete"],
	},
	{
		collection: "orders",
		hints: () => [{ topic: "admin-orders" }],
		name: "orders:admin",
		needs: ["status"],
		operations: ["insert"],
	},
	{
		collection: "jackpots",
		hints: () => [{ topic: "jackpot" }],
		name: "jackpot",
		operations: ["insert", "update"],
	},
];

function lookups(rows: Record<string, LiveDoc[]>) {
	const calls: { collection: string; fields: string[]; ids: string[] }[] = [];
	const resolver = new LiveDocResolver(
		routes,
		(collection, ids, fields) => {
			calls.push({
				collection,
				fields: [...fields],
				ids: ids.map(String),
			});
			return Promise.resolve(
				(rows[collection] ?? []).filter((row) =>
					ids.map(String).includes(String(row._id))
				)
			);
		},
		3
	);
	return { calls, resolver };
}

const change = (
	coll: string,
	operationType: string,
	id: string,
	fullDocument?: LiveDoc
): ChangeEvent => ({
	_id: `${operationType}:${id}`,
	documentKey: { _id: id },
	fullDocument,
	ns: { coll },
	operationType,
});

describe("LiveDocResolver", () => {
	test("needs are the union per collection, and the only fields kept of a document", async () => {
		const { calls, resolver } = lookups({});
		expect(resolver.fieldsOf("orders")).toEqual(["userId", "status"]);
		expect(resolver.fieldsOf("jackpots")).toEqual([]);
		expect(resolver.allFields()).toEqual(["status", "userId"]);
		const docs = await resolver.resolve([
			change("orders", "insert", oid(1), {
				_id: oid(1),
				amount: 5000,
				note: "private note",
				status: "pending",
				userId: oid(0xa),
			}),
		]);
		expect(docs.get(`orders:${oid(1)}`)).toEqual({
			status: "pending",
			userId: oid(0xa),
		});
		expect(calls).toEqual([]);
	});

	test("updated rows are read once per collection and batch, then remembered", async () => {
		const { calls, resolver } = lookups({
			orders: [
				{ _id: oid(1), amount: 1, userId: oid(0xa) },
				{ _id: oid(2), amount: 2, userId: oid(0xb) },
			],
		});
		const batch = [
			change("orders", "update", oid(1)),
			change("orders", "update", oid(2)),
			change("orders", "update", oid(1)),
			change("jackpots", "update", oid(9)),
		];
		const docs = await resolver.resolve(batch);
		expect(calls).toEqual([
			{
				collection: "orders",
				fields: ["userId", "status"],
				ids: [oid(1), oid(2)],
			},
		]);
		expect(docs.get(`orders:${oid(1)}`)).toEqual({ userId: oid(0xa) });
		expect(docs.get(`orders:${oid(2)}`)).toEqual({ userId: oid(0xb) });
		expect(docs.has(`jackpots:${oid(9)}`)).toBe(false);
		await resolver.resolve(batch);
		expect(calls.length).toBe(1);
	});

	test("an update of an id field forgets the row and reads it again", async () => {
		const rows: LiveDoc[] = [{ _id: oid(1), userId: oid(0xa) }];
		const { calls, resolver } = lookups({ orders: rows });
		const plain = change("orders", "update", oid(1));
		await resolver.resolve([plain]);
		rows[0] = { _id: oid(1), userId: oid(0xb) };
		const moved = await resolver.resolve([
			plain,
			{
				...plain,
				updateDescription: { updatedFields: { userId: oid(0xb) } },
			},
		]);
		expect(moved.get(`orders:${oid(1)}`)).toEqual({ userId: oid(0xb) });
		rows[0] = { _id: oid(1) };
		const cleared = await resolver.resolve([
			{ ...plain, updateDescription: { removedFields: ["userId"] } },
		]);
		expect(cleared.get(`orders:${oid(1)}`)).toEqual({});
		// Any other field leaves the remembered row alone.
		await resolver.resolve([
			{ ...plain, updateDescription: { updatedFields: { amount: 3 } } },
		]);
		expect(calls.length).toBe(3);
	});

	test("a deleted row is known only when it was seen before", async () => {
		const { calls, resolver } = lookups({});
		await resolver.resolve([
			change("orders", "insert", oid(1), { _id: oid(1), userId: oid(0xa) }),
		]);
		const docs = await resolver.resolve([
			change("orders", "delete", oid(1)),
			change("orders", "delete", oid(2)),
		]);
		expect(docs.get(`orders:${oid(1)}`)).toEqual({ userId: oid(0xa) });
		expect(docs.has(`orders:${oid(2)}`)).toBe(false);
		// Never looked up (the row is gone), and forgotten after the delete.
		expect(calls).toEqual([]);
		const after = await resolver.resolve([change("orders", "delete", oid(1))]);
		expect(after.has(`orders:${oid(1)}`)).toBe(false);
	});

	test("the cache is bounded and a failed read leaves the row unknown", async () => {
		const resolver = new LiveDocResolver(
			routes,
			() => Promise.reject(new Error("database away")),
			2
		);
		for (let i = 1; i <= 3; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one batch after another
			await resolver.resolve([
				change("orders", "insert", oid(i), { _id: oid(i), userId: oid(0xa) }),
			]);
		}
		// Row 1 fell out of the cache; its read fails; rows 2 and 3 are cached.
		const docs = await resolver.resolve([
			change("orders", "update", oid(1)),
			change("orders", "update", oid(2)),
			change("orders", "update", oid(3)),
		]);
		expect([...docs.keys()].sort()).toEqual([
			`orders:${oid(2)}`,
			`orders:${oid(3)}`,
		]);
	});
});

describe("specsOf", () => {
	test("gives a route its document, or null when it is unknown", () => {
		const [orders] = routes as [LiveRoute];
		const docs = new Map([[`orders:${oid(1)}`, { userId: oid(0xa) }]]);
		expect(specsOf(orders, change("orders", "update", oid(1)), docs)).toEqual([
			{ topic: "orders", users: [oid(0xa)] },
		]);
		expect(specsOf(orders, change("orders", "delete", oid(2)), docs)).toEqual([
			{ topic: "orders", users: [null] },
		]);
	});

	test("a route that throws yields no hints", () => {
		const broken: LiveRoute = {
			collection: "orders",
			hints: () => {
				throw new Error("bug");
			},
			name: "broken",
			operations: ["insert"],
		};
		expect(
			specsOf(broken, change("orders", "insert", oid(1)), new Map())
		).toEqual([]);
	});

	test("keyOf and idOf read ids as strings", () => {
		expect(keyOf(change("orders", "insert", oid(1)))).toBe(oid(1));
		expect(keyOf({ _id: 1 })).toBeNull();
		expect(idOf({ number: 42 }, "number")).toBe("42");
		expect(idOf({ userId: null }, "userId")).toBeNull();
		expect(idOf(null, "userId")).toBeNull();
	});
});

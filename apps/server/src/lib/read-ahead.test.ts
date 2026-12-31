// Run: cd apps/server && bun test src/lib/read-ahead.test.ts
import { describe, expect, test } from "bun:test";

import { readAhead } from "./read-ahead";

interface Row {
	id: string;
	name: string;
}

/** A table that says which ids each read asked for. */
function table(rows: Record<string, string>) {
	const reads: string[][] = [];
	const start = readAhead<Row>(
		(ids) => {
			reads.push(ids);
			return Promise.resolve(
				ids.flatMap((id) => (rows[id] ? [{ id, name: rows[id] }] : []))
			);
		},
		(row) => row.id
	);
	return { reads, rows, start };
}

describe("readAhead", () => {
	test("reads the ids of last time before they are asked for", async () => {
		const { reads, start } = table({ a: "A", b: "B" });
		expect(await start()(["a", "b", null, "a"])).toHaveLength(2);
		expect(reads).toEqual([["a", "b"]]);

		const rowsOf = start();
		expect(reads).toEqual([
			["a", "b"],
			["a", "b"],
		]);
		expect(await rowsOf(["a", "b"])).toHaveLength(2);
		expect(reads).toHaveLength(2);
	});

	test("keeps no rows: a change shows in the next request", async () => {
		const { rows, start } = table({ a: "A" });
		await start()(["a"]);
		rows.a = "changed";
		expect(await start()(["a"])).toEqual([{ id: "a", name: "changed" }]);
	});

	test("requests of the same moment share the early read", async () => {
		const { reads, start } = table({ a: "A" });
		await start()(["a"]);
		reads.length = 0;
		const [first, second] = [start(), start()];
		expect(await first(["a"])).toEqual(await second(["a"]));
		expect(reads).toEqual([["a"]]);
	});

	test("gives exactly the ids asked for, and reads only new ones after", async () => {
		const { reads, start } = table({ a: "A", b: "B", c: "C" });
		await start()(["a", "b"]);
		reads.length = 0;
		const rows = await start()(["b", "c"]);
		expect(rows.map((row) => row.id)).toEqual(["b", "c"]);
		expect(reads).toEqual([["a", "b"], ["c"]]);
		expect(await start()([])).toEqual([]);
	});

	test("a failed early read fails the request that needs it, not the next", async () => {
		const database: { broken: boolean } = { broken: false };
		const start = readAhead<Row>(
			(ids) =>
				database.broken
					? Promise.reject(new Error("down"))
					: Promise.resolve(ids.map((id) => ({ id, name: id }))),
			(row) => row.id
		);
		await start()(["a"]);
		database.broken = true;
		const rowsOf = start();
		await Promise.resolve();
		await expect(rowsOf(["a"])).rejects.toThrow("down");
		database.broken = false;
		expect(await start()(["a"])).toHaveLength(1);
	});
});

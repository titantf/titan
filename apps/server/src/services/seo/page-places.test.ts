import { expect, test } from "bun:test";

import { pagePlaces } from "./page-places";

/** A list of ids 1 to `count`, and how many of them each search passed. */
function list(count: number) {
	const ids = Array.from({ length: count }, (_, i) => i + 1);
	const passed: number[] = [];
	const after = (id: number | null) => ids.filter((n) => n > (id ?? 0));
	const places = pagePlaces<number>(3, (id, skip) => {
		passed.push(skip + 1);
		return Promise.resolve(after(id)[skip] ?? null);
	});
	const read = async (page: number) => {
		const start = await places.startAfter(page);
		if (start === "past the end") {
			return [];
		}
		const rows = after(start.after).slice(0, 3);
		places.ended(page, rows);
		return rows;
	};
	return { ids, passed, read };
}

test("page after page: every row once, and nothing is counted", async () => {
	const { ids, passed, read } = list(8);
	const pages = [await read(1), await read(2), await read(3), await read(4)];
	expect(pages).toEqual([[1, 2, 3], [4, 5, 6], [7, 8], []]);
	expect(pages.flat()).toEqual(ids);
	// Only page 4, past the end: page 3 was not full, so its end is not known.
	expect(passed).toEqual([3]);
});

test("a late page first: the same rows, counted once", async () => {
	const { passed, read } = list(12);
	expect(await read(4)).toEqual([10, 11, 12]);
	expect(await read(4)).toEqual([10, 11, 12]);
	expect(passed).toEqual([9]);
	expect(await read(2)).toEqual([4, 5, 6]);
	expect(await read(3)).toEqual([7, 8, 9]);
	// Page 2 had to be found; page 3 starts where page 2 ended.
	expect(passed).toEqual([9, 3]);
});

test("new rows at the end land on the last page and then on a new one", async () => {
	const { ids, read } = list(4);
	expect(await read(2)).toEqual([4]);
	ids.push(5, 6, 7);
	expect(await read(2)).toEqual([4, 5, 6]);
	expect(await read(3)).toEqual([7]);
});

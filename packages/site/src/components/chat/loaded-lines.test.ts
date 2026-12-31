import { describe, expect, test } from "bun:test";
import type { MessagesResponse } from "@hype/contracts/chat";

import { goneLines, idBefore } from "./loaded-lines";

const id = (n: number) => n.toString(16).padStart(24, "0");
const ids = (...list: number[]) => list.map(id);

const page = (items: string[], after: string | null, hasMore = false) =>
	({
		cursor: { after, before: null, eventsAfter: null },
		hasMore,
		items: items.map((lineId) => ({ id: lineId })),
	}) as unknown as MessagesResponse;

describe("lines that are gone", () => {
	test("those a page should have and has not", () => {
		const gone = goneLines(ids(1, 2, 3), id(0), page(ids(2), id(2)));
		expect([...gone]).toEqual(ids(1, 3));
	});

	test("nothing about lines past the end of a page", () => {
		const first = page(ids(1, 2), id(2), true);
		expect([...goneLines(ids(1, 2, 3, 4), id(0), first)]).toEqual([]);
		const nowhere = page(ids(1, 2), null, true);
		expect([...goneLines(ids(1, 9), id(0), nowhere)]).toEqual([]);
	});
});

test("the id before another", () => {
	expect(idBefore("6ade8b360000000000000010")).toBe("6ade8b36000000000000000f");
	expect(idBefore("6ade8b370000000000000000")).toBe("6ade8b36ffffffffffffffff");
	expect(idBefore(id(0))).toBe(id(0));
	expect(idBefore("other")).toBe("other");
});

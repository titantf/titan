import { describe, expect, test } from "bun:test";

import { historySort, listFilter, listSort } from "./list-options-query";

describe("list option params", () => {
	const sort = listSort(["newest", "oldest"] as const, "newest");
	const status = listFilter(["open", "closed"] as const);

	test("a known value passes", () => {
		expect(sort.parse("oldest")).toBe("oldest");
		expect(status.parse("closed")).toBe("closed");
		expect(historySort.parse("oldest")).toBe("oldest");
	});

	test("missing or unknown values fall back", () => {
		expect(sort.parse(undefined)).toBe("newest");
		expect(sort.parse("best")).toBe("newest");
		expect(sort.parse(["oldest", "x"])).toBe("newest");
		expect(status.parse(undefined)).toBeUndefined();
		expect(status.parse("maybe")).toBeUndefined();
		expect(historySort.parse("random")).toBe("newest");
	});
});

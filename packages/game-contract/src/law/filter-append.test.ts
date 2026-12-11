import { describe, expect, it } from "bun:test";

import { addToAnyNone, appendTo, withAppended } from "./filter-append";

describe("appendTo", () => {
	it("starts a list or copies it with the value appended", () => {
		expect(appendTo(undefined, 1)).toEqual([1]);
		const list = [1, 2];
		const next = appendTo(list, 3);
		expect(next).toEqual([1, 2, 3]);
		expect(list).toEqual([1, 2]);
	});
});

describe("withAppended", () => {
	it("appends to one key and keeps the others", () => {
		const set = { all: [1], none: [2] };
		expect(withAppended<"all" | "none", number>(set, "none", 3)).toEqual({
			all: [1],
			none: [2, 3],
		});
		expect(set).toEqual({ all: [1], none: [2] });
		expect(withAppended<"all" | "none", number>(undefined, "all", 5)).toEqual({
			all: [5],
		});
	});
});

describe("addToAnyNone", () => {
	it("adds to none when negated, else to any", () => {
		const a = addToAnyNone(undefined, "koth", false);
		expect(a).toEqual({ any: ["koth"] });
		expect(addToAnyNone(a, "mvm", true)).toEqual({
			any: ["koth"],
			none: ["mvm"],
		});
		expect(a).toEqual({ any: ["koth"] });
	});
});

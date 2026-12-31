/// <reference types="bun" />
import { expect, test } from "bun:test";

import { readRecent } from "./recent-searches";

test("the kept searches come back, at most six", () => {
	expect(readRecent('["key","hat"]')).toEqual(["key", "hat"]);
	expect(readRecent(JSON.stringify([..."abcdefgh"]))).toEqual([..."abcdef"]);
});

test("nothing kept, or something else in the storage, is no searches", () => {
	for (const bad of [null, "", "{", "null", '{"a":1}', "[1]"]) {
		expect(readRecent(bad)).toEqual([]);
	}
});

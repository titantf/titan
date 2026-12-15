/// <reference types="bun" />
import { expect, test } from "bun:test";

import { dropIndex } from "./drop-index";

test("a dragged row lands after every row whose middle it passed", () => {
	const others = [20, 60, 140];
	expect(dropIndex(others, 5)).toBe(0);
	expect(dropIndex(others, 61)).toBe(2);
	expect(dropIndex(others, 900)).toBe(3);
	expect(dropIndex([], 10)).toBe(0);
});

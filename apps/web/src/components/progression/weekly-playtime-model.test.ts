/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { itemLine } from "./weekly-playtime-model";

describe("itemLine", () => {
	test("item lines show a count above one", () => {
		expect(itemLine({ name: "Supply Drop Fragment", qty: 5 })).toBe(
			"5x Supply Drop Fragment"
		);
		expect(itemLine({ name: "Epic Chest", qty: 1 })).toBe("Epic Chest");
	});
});

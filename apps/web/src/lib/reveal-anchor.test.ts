/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { anchorOf, blockOf } from "./reveal-anchor";

describe("reveal", () => {
	test("a row goes to the middle, a card taller than the window to its top", () => {
		expect(blockOf({ offsetHeight: 64 }, 900)).toBe("center");
		expect(blockOf({ offsetHeight: 900 }, 900)).toBe("center");
		expect(blockOf({ offsetHeight: 2100 }, 900)).toBe("start");
	});

	test("the anchor of an address", () => {
		expect(anchorOf("/settings/general#notifications")).toBe("notifications");
		expect(anchorOf("#email-settings")).toBe("email-settings");
		expect(anchorOf("#")).toBeUndefined();
		expect(anchorOf("")).toBeUndefined();
	});
});

/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	DEFAULT_LOOK,
	lookAttributes,
	parseLook,
	serializeLook,
} from "./accent";

describe("full width look", () => {
	test("is off by default and sets no attribute", () => {
		expect(DEFAULT_LOOK.fullWidth).toBe(false);
		expect(lookAttributes(DEFAULT_LOOK)["data-full-width"]).toBeUndefined();
		expect(serializeLook(DEFAULT_LOOK)).not.toContain("full");
	});

	test("round-trips through the cookie and marks <html>", () => {
		const look = { ...DEFAULT_LOOK, fullWidth: true };
		const cookie = serializeLook(look);
		expect(cookie).toContain("full=1");
		expect(parseLook(cookie)).toEqual(look);
		expect(lookAttributes(look)["data-full-width"]).toBe("");
	});

	test("an old boxed cookie falls back to the default width", () => {
		const look = parseLook("accent=red&boxed=1");
		expect(look.fullWidth).toBe(false);
		expect(look.accent).toBe("red");
		expect(lookAttributes(look)).not.toHaveProperty("data-boxed");
	});
});

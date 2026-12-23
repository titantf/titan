/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	ACTION_PATH,
	destinationOf,
	SECURITY_PATH,
	setupPathTo,
} from "./destination";

describe("where the setup goes on to", () => {
	test("only to our own places", () => {
		expect(destinationOf("/admin/staff?tab=a")).toBe("/admin/staff?tab=a");
		expect(destinationOf(SECURITY_PATH)).toBe(SECURITY_PATH);
		expect(destinationOf(ACTION_PATH)).toBe(ACTION_PATH);
		for (const other of ["https://evil.example", "//evil.example", "/u/1", 1]) {
			expect(destinationOf(other)).toBe("/admin");
		}
		expect(destinationOf(null)).toBe("/admin");
	});

	test("the page's own address keeps it", () => {
		expect(setupPathTo("/admin/bans?q=a b")).toBe(
			"/two-step?next=%2Fadmin%2Fbans%3Fq%3Da%20b"
		);
		expect(setupPathTo(ACTION_PATH)).toBe(ACTION_PATH);
		expect(setupPathTo(null)).toBe("/two-step");
	});
});

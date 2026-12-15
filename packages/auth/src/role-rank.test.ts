import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import {
	adminRoleQuery,
	hasRole,
	highestRole,
	outranks,
	staffRoleQuery,
} from "./role-rank";

/** What MongoDB does with `{ role: query }` on one stored role. */
const matches = (
	query: { $nin: (string | null)[]; $regex: RegExp },
	role: string | null
): boolean => !query.$nin.includes(role) && query.$regex.test(role ?? "");

const IMPORT_RE = /^\s*import\s/m;
const REQUIRE_RE = /\brequire\(/;

describe("role-rank", () => {
	test("has no imports (stays out of Better Auth's bundle graph)", () => {
		const source = readFileSync(
			new URL("./role-rank.ts", import.meta.url),
			"utf8"
		);
		expect(source).not.toMatch(IMPORT_RE);
		expect(source).not.toMatch(REQUIRE_RE);
	});

	test("ranks comma lists by their highest role", () => {
		expect(highestRole("user,mod")).toBe("mod");
		expect(hasRole("admin", "mod")).toBe(true);
		expect(hasRole("user", "mod")).toBe(false);
		expect(outranks("root", "admin")).toBe(true);
		expect(outranks("mod", "mod")).toBe(false);
	});

	test("staff and admin role queries skip plain players and keep every staff role", () => {
		const stored = [null, "", "user", "mod", "user,admin", "admin", "root"];
		expect(stored.filter((r) => matches(staffRoleQuery(), r))).toEqual([
			"mod",
			"user,admin",
			"admin",
			"root",
		]);
		expect(stored.filter((r) => matches(adminRoleQuery(), r))).toEqual([
			"user,admin",
			"admin",
			"root",
		]);
		// Mongoose casts a filter in place: every call needs its own object.
		expect(staffRoleQuery()).not.toBe(staffRoleQuery());
	});
});

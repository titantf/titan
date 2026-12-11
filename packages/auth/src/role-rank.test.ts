import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { hasRole, highestRole, outranks } from "./role-rank";

const IMPORT_RE = /^\s*import\s/mu;
const REQUIRE_RE = /\brequire\(/u;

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
});

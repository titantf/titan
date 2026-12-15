import { describe, expect, test } from "bun:test";

import { adminNavGroups } from "@/config/admin-nav";

import { parseFolded } from "./admin-nav-state";

describe("parseFolded", () => {
	test("no cookie folds nothing", () => {
		expect(parseFolded(undefined)).toEqual([]);
		expect(parseFolded("")).toEqual([]);
	});

	test("reads the saved titles back", () => {
		const saved = encodeURIComponent("People,Servers");
		expect(parseFolded(saved)).toEqual(["People", "Servers"]);
	});

	test("a broken cookie folds nothing", () => {
		expect(parseFolded("%E0%A4%A")).toEqual([]);
	});

	test("group titles survive the comma list", () => {
		for (const group of adminNavGroups) {
			expect(group.title.includes(",")).toBe(false);
		}
	});
});

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { changeKey, hasPassed, rememberPass } from "./passed";

const DAY_MS = 24 * 60 * 60 * 1000;
const change = (before: string, after: string) =>
	`:100644 100644 ${before.repeat(40)} ${after.repeat(40)} M\tapps/a.ts`;

describe("changeKey", () => {
	test("the same change under the same rules has the same key", () => {
		expect(changeKey(change("a", "b"), "r")).toBe(
			changeKey(change("a", "b"), "r")
		);
	});

	test("another version before, another after or other rules is a new key", () => {
		const keys = [
			changeKey(change("a", "b"), "r"),
			changeKey(change("c", "b"), "r"),
			changeKey(change("a", "c"), "r"),
			changeKey(change("a", "b"), "s"),
		];
		expect(new Set(keys).size).toBe(4);
	});
});

describe("passes", () => {
	let dir = "";
	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "precheck-passed-"));
	});
	afterEach(() => rmSync(dir, { force: true, recursive: true }));

	test("only a noted key has passed", () => {
		expect(hasPassed(dir, "one")).toBe(false);
		rememberPass(dir, "one");
		expect(hasPassed(dir, "one")).toBe(true);
		expect(hasPassed(dir, "two")).toBe(false);
	});

	test("a pass counts for a day, then the next one drops it", () => {
		rememberPass(dir, "one");
		const later = Date.now() + DAY_MS + 1000;
		expect(hasPassed(dir, "one", later)).toBe(false);
		rememberPass(dir, "two", later);
		expect(readdirSync(dir)).toEqual(["two"]);
	});
});

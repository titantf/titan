import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { hasGitHistory } from "./git-history";

const MISSING_BINARY = "git-binary-that-is-not-installed";
const dirs: string[] = [];

afterEach(() => {
	for (const dir of dirs.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

describe("hasGitHistory", () => {
	test("is true inside this repository", () => {
		expect(hasGitHistory(import.meta.dir)).toBe(true);
	});

	test("is false in a folder outside any Git work tree", () => {
		const dir = mkdtempSync(path.join(tmpdir(), "docs-no-git-"));
		dirs.push(dir);
		expect(hasGitHistory(dir)).toBe(false);
	});

	test("is false, without throwing, when there is no git binary", () => {
		expect(hasGitHistory(import.meta.dir, MISSING_BINARY)).toBe(false);
	});
});

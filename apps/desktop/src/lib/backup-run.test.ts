/// <reference types="bun" />
import { expect, test } from "bun:test";

import { backupText, restoreText } from "./backup-run";

test("a backup names its file, and at most five names it left out", () => {
	const backup = { created: 1, name: "a.zip", path: "D:/a.zip", size: 1024 };
	expect(backupText({ ...backup, leftOut: [] })).toStartWith(
		"Backup saved: D:/a.zip ("
	);
	expect(backupText({ ...backup, leftOut: [] })).not.toContain("Also left out");
	expect(
		backupText({ ...backup, leftOut: ["a", "b", "c", "d", "e", "f"] })
	).toEndWith("can't be restored: a, b, c, d, e and 1 more.");
});

test("a restore says where the old folders are", () => {
	expect(restoreText({ files: 3, previous: [] })).toBe("Restored 3 files");
	expect(restoreText({ files: 3, previous: ["a", "b"] })).toBe(
		"Restored 3 files. Previous folders kept in a and b"
	);
});

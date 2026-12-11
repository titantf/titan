/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	BACKUP_CODE_ALPHABET,
	backupCodesClipboard,
	backupCodesFile,
	backupCodesLevel,
	formatBackupCode,
	isBackupCode,
} from "./backup-codes";

describe("formatBackupCode", () => {
	test("puts the dash in after the fifth character", () => {
		expect(formatBackupCode("K7M2Q")).toBe("K7M2Q");
		expect(formatBackupCode("K7M2Q9")).toBe("K7M2Q-9");
		expect(formatBackupCode("K7M2Q9TXRD")).toBe("K7M2Q-9TXRD");
	});

	test("accepts lower case, spaces and a typed dash", () => {
		expect(formatBackupCode("k7m2q9txrd")).toBe("K7M2Q-9TXRD");
		expect(formatBackupCode(" k7m2q 9txrd ")).toBe("K7M2Q-9TXRD");
		expect(formatBackupCode("k7m2q-9txrd")).toBe("K7M2Q-9TXRD");
	});

	test("cuts what is longer than one code", () => {
		expect(formatBackupCode("K7M2Q-9TXRD-EXTRA")).toBe("K7M2Q-9TXRD");
	});

	test("deleting back over the dash leaves no dangling dash", () => {
		expect(formatBackupCode("K7M2Q-")).toBe("K7M2Q");
		expect(formatBackupCode("")).toBe("");
	});

	test("formatting twice changes nothing", () => {
		const once = formatBackupCode("k7m2q9txrd");
		expect(formatBackupCode(once)).toBe(once);
	});
});

describe("isBackupCode", () => {
	test("only a full, formatted code passes", () => {
		expect(isBackupCode("K7M2Q-9TXRD")).toBe(true);
		expect(isBackupCode("K7M2Q-9TXR")).toBe(false);
		expect(isBackupCode("K7M2Q9TXRD")).toBe(false);
		expect(isBackupCode("k7m2q-9txrd")).toBe(false);
		expect(isBackupCode("123456")).toBe(false);
	});
});

describe("alphabet", () => {
	test("has no look-alike characters", () => {
		for (const char of "0O1IL") {
			expect(BACKUP_CODE_ALPHABET.includes(char)).toBe(false);
		}
	});

	test("every character survives the input format", () => {
		const code = BACKUP_CODE_ALPHABET.slice(0, 10);
		expect(formatBackupCode(code).replace("-", "")).toBe(code);
	});
});

describe("backupCodesLevel", () => {
	test("none, low, ok", () => {
		expect(backupCodesLevel(0)).toBe("none");
		expect(backupCodesLevel(1)).toBe("low");
		expect(backupCodesLevel(2)).toBe("low");
		expect(backupCodesLevel(3)).toBe("ok");
		expect(backupCodesLevel(10)).toBe("ok");
	});
});

describe("backupCodesFile", () => {
	const file = backupCodesFile({
		account: "Sample Soldier",
		codes: ["AAAAA-BBBBB", "CCCCC-DDDDD"],
		madeOn: "Nov 30, 2026",
	});

	test("names the account and the date", () => {
		expect(file).toContain("Account: Sample Soldier");
		expect(file).toContain("Made on: Nov 30, 2026");
	});

	test("lists every code on its own numbered line", () => {
		expect(file).toContain(" 1. AAAAA-BBBBB\r\n");
		expect(file).toContain(" 2. CCCCC-DDDDD\r\n");
	});

	test("says that new codes turn these off", () => {
		expect(file).toContain("turns these off");
	});
});

describe("backupCodesClipboard", () => {
	test("one code per line", () => {
		expect(backupCodesClipboard(["AAAAA-BBBBB", "CCCCC-DDDDD"])).toBe(
			"AAAAA-BBBBB\nCCCCC-DDDDD"
		);
	});
});

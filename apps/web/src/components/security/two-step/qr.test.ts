/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { groupSetupKey, isQrMatrix, qrPath, setupKeyFromUri } from "./qr";
import { SAMPLE_SETUP } from "./sample-two-step";

describe("qrPath", () => {
	test("one rectangle per run of dark modules", () => {
		expect(qrPath({ rows: ["110", "001", "000"], size: 3 })).toBe(
			"M0 0h2v1h-2zM2 1h1v1h-1z"
		);
	});

	test("an empty matrix draws nothing", () => {
		expect(qrPath({ rows: ["00", "00"], size: 2 })).toBe("");
	});

	test("a full row is one run", () => {
		expect(qrPath({ rows: ["111"], size: 3 })).toBe("M0 0h3v1h-3z");
	});

	test("the path covers exactly the dark modules of the sample", () => {
		const dark = SAMPLE_SETUP.qr.rows.join("").split("1").length - 1;
		const covered = [...qrPath(SAMPLE_SETUP.qr).matchAll(/h(?<run>\d+)v1/gu)].reduce(
			(sum, match) => sum + Number(match[1]),
			0
		);
		expect(covered).toBe(dark);
	});
});

describe("isQrMatrix", () => {
	test("the sample is a square of 0 and 1", () => {
		expect(isQrMatrix(SAMPLE_SETUP.qr)).toBe(true);
	});

	test("refuses ragged, too small or foreign data", () => {
		expect(isQrMatrix(null)).toBe(false);
		expect(isQrMatrix({ rows: ["10", "01"], size: 2 })).toBe(false);
		const { rows } = SAMPLE_SETUP.qr;
		expect(isQrMatrix({ rows: rows.slice(1), size: rows.length })).toBe(false);
		expect(
			isQrMatrix({
				rows: [rows[0]?.replace("1", "x") ?? "", ...rows.slice(1)],
				size: rows.length,
			})
		).toBe(false);
	});
});

describe("setupKeyFromUri", () => {
	test("reads the secret of a better-auth address", () => {
		expect(
			setupKeyFromUri(
				"otpauth://totp/titan.tf:Sample%20Soldier?secret=JBSWY3DPEHPK3PXP&issuer=titan.tf&digits=6&period=30"
			)
		).toBe("JBSWY3DPEHPK3PXP");
	});

	test("capitals, whatever the address used", () => {
		expect(setupKeyFromUri("otpauth://totp/a:b?secret=jbswy3dp")).toBe(
			"JBSWY3DP"
		);
	});

	test("null without a usable secret", () => {
		expect(setupKeyFromUri("otpauth://totp/a:b?issuer=x")).toBeNull();
		expect(
			setupKeyFromUri("otpauth://totp/a:b?secret=not%20base32!")
		).toBeNull();
		expect(setupKeyFromUri("")).toBeNull();
	});

	test("the sample address has a key", () => {
		expect(setupKeyFromUri(SAMPLE_SETUP.totpURI)).not.toBeNull();
	});
});

describe("groupSetupKey", () => {
	test("groups of four, the rest in the last group", () => {
		expect(groupSetupKey("JBSWY3DPEH")).toEqual(["JBSW", "Y3DP", "EH"]);
		expect(groupSetupKey("")).toEqual([]);
	});
});

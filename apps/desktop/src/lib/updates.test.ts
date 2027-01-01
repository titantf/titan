/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import type { AppInfo, UpdateStatus } from "./types";
import { downloadPercent, updateDescription } from "./updates";

const info: AppInfo = {
	arch: "x86_64",
	logDir: "logs",
	platform: "windows",
	portable: false,
	updaterConfigured: true,
	version: "0.1.0",
};
const base = {
	configured: true,
	currentVersion: "0.1.0",
	later: false,
} as const;

describe("downloadPercent", () => {
	test("is null while the size is unknown", () => {
		expect(downloadPercent(10, null)).toBeNull();
		expect(downloadPercent(10, 0)).toBeNull();
	});

	test("rounds down and never passes 100", () => {
		expect(downloadPercent(1, 3)).toBe(33);
		expect(downloadPercent(50, 40)).toBe(100);
	});
});

describe("updateDescription", () => {
	test("falls back to app info before the status loads", () => {
		expect(updateDescription(undefined, info)).toBe(
			"Version 0.1.0 · windows x86_64"
		);
	});

	test("says when the build has no update feed", () => {
		const status: UpdateStatus = {
			...base,
			configured: false,
			phase: "idle",
		};
		expect(updateDescription(status, info)).toBe(
			"Updates are not configured for this build"
		);
	});

	test("describes each phase", () => {
		const cases: [UpdateStatus, string][] = [
			[
				{ ...base, phase: "idle" },
				"Version 0.1.0 · Updates download in the background",
			],
			[{ ...base, phase: "checking" }, "Version 0.1.0 · Checking for updates…"],
			[
				{ ...base, phase: "upToDate" },
				"Version 0.1.0 · You're on the latest version",
			],
			[
				{
					...base,
					downloaded: 21,
					phase: "downloading",
					total: 42,
					version: "0.1.1",
				},
				"Downloading version 0.1.1 in the background · 50%",
			],
			[
				{ ...base, notes: null, phase: "ready", version: "0.1.1" },
				"Version 0.1.1 is downloaded. Restart to finish updating.",
			],
			[
				{ ...base, message: "Couldn't check for updates.", phase: "error" },
				"Version 0.1.0 · Couldn't check for updates.",
			],
		];
		for (const [status, text] of cases) {
			expect(updateDescription(status, info)).toBe(text);
		}
	});
});

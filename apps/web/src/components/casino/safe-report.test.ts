/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { ApiError } from "@/lib/api-client";
import { attemptReport, failedReport, safeOutcome } from "./safe-report";

describe("what a try answers", () => {
	test("a wrong code: the new prize and the coins left, no hint", () => {
		expect(
			attemptReport(4719, {
				exploded: false,
				luckycoins: 45,
				pot: 102_505,
				result: "failed",
			})
		).toEqual({
			code: 4719,
			detail: "The prize is now $1,025.05 credits. 45 lucky coins left.",
			title: "Wrong code",
			tone: "wrong",
		});
	});

	test("the last wrong code a safe takes says it blew up", () => {
		const report = attemptReport(4719, {
			exploded: true,
			luckycoins: 1,
			pot: 500_000,
			result: "failed",
		});
		expect(report.title).toBe("The safe exploded");
		expect(report.detail).toContain("1 lucky coin left.");
		expect(report.tone).toBe("wrong");
	});

	test("the right code uses the server's own message", () => {
		const report = attemptReport(42, {
			luckycoins: 10,
			message: "You won $1,025.05!",
			pot: 102_505,
			result: "unlocked",
			safeNumber: 7,
		});
		expect(report).toEqual({
			code: 42,
			detail: "You won $1,025.05!",
			title: "You opened the safe",
			tone: "success",
		});
	});

	test("the 3D safe plays the same outcome", () => {
		expect(safeOutcome({ result: "unlocked" })).toBe("unlocked");
		expect(safeOutcome({ exploded: true, result: "failed" })).toBe("exploded");
		expect(safeOutcome({ exploded: false, result: "failed" })).toBe("locked");
	});

	test("no answer says that the code may have counted, a refusal does not", () => {
		const lost = failedReport(42, new TypeError("Failed to fetch"));
		expect(lost.title).toBe("The safe did not answer");
		expect(lost.detail).toContain("may have counted");
		const refused = new ApiError(400, "NOT_ENOUGH_COINS", "Not enough coins");
		expect(failedReport(42, refused)).toEqual({
			code: 42,
			detail: null,
			title: "Not enough coins",
			tone: "muted",
		});
	});
});

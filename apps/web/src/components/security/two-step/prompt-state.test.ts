/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	failureMessage,
	lockWait,
	promptStage,
	RECOVERY_WAIT_DAYS,
	recoveryDaysLeft,
	recoveryRemovesAt,
	triesLeftNote,
} from "./prompt-state";

const NOW = Date.UTC(2026, 10, 30, 12);
const inMinutes = (n: number) => new Date(NOW + n * 60_000).toISOString();

describe("promptStage", () => {
	test("no failure and a wrong code keep the boxes", () => {
		expect(promptStage(null, NOW)).toBe("entry");
		expect(promptStage({ code: "INVALID_CODE", triesLeft: 2 }, NOW)).toBe(
			"entry"
		);
		expect(promptStage({ code: "INVALID_BACKUP_CODE" }, NOW)).toBe("entry");
	});

	test("locked until the time the server names", () => {
		const failure = {
			code: "ACCOUNT_TEMPORARILY_LOCKED" as const,
			lockedUntil: inMinutes(15),
		};
		expect(promptStage(failure, NOW)).toBe("locked");
		expect(promptStage(failure, NOW + 15 * 60_000)).toBe("entry");
	});

	test("locked with no end time stays locked", () => {
		expect(promptStage({ code: "ACCOUNT_TEMPORARILY_LOCKED" }, NOW)).toBe(
			"locked"
		);
		expect(
			promptStage(
				{ code: "ACCOUNT_TEMPORARILY_LOCKED", lockedUntil: "nonsense" },
				NOW
			)
		).toBe("locked");
	});

	test("a used-up sign-in step asks to start again", () => {
		expect(
			promptStage({ code: "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE" }, NOW)
		).toBe("expired");
		expect(promptStage({ code: "INVALID_TWO_FACTOR_COOKIE" }, NOW)).toBe(
			"expired"
		);
	});
});

describe("triesLeftNote", () => {
	test("named only when few are left", () => {
		expect(triesLeftNote(undefined)).toBe("");
		expect(triesLeftNote(4)).toBe("");
		expect(triesLeftNote(3)).toBe(" 3 tries left.");
		expect(triesLeftNote(1)).toBe(" 1 try left.");
		expect(triesLeftNote(0)).toBe("");
	});
});

describe("failureMessage", () => {
	test("a wrong app code", () => {
		expect(failureMessage({ code: "INVALID_CODE", triesLeft: 2 })).toBe(
			"That code is not right. Wait for the app to show a new one, then type it. 2 tries left."
		);
	});

	test("a wrong backup code", () => {
		expect(failureMessage({ code: "INVALID_BACKUP_CODE" })).toBe(
			"That backup code is not right, or it was used before."
		);
	});

	test("nothing for the other stages", () => {
		expect(failureMessage(null)).toBeNull();
		expect(failureMessage({ code: "ACCOUNT_TEMPORARILY_LOCKED" })).toBeNull();
	});
});

describe("lockWait", () => {
	test("whole minutes, rounded up", () => {
		expect(lockWait(inMinutes(15), NOW)).toBe("15 minutes");
		expect(lockWait(inMinutes(13.2), NOW)).toBe("14 minutes");
		expect(lockWait(inMinutes(1), NOW)).toBe("1 minute");
		expect(lockWait(inMinutes(0.4), NOW)).toBe("1 minute");
	});

	test("over or unknown", () => {
		expect(lockWait(inMinutes(-1), NOW)).toBe("less than a minute");
		expect(lockWait(undefined, NOW)).toBe("a few minutes");
	});
});

describe("recovery", () => {
	test("a new request waits the full period", () => {
		expect(recoveryDaysLeft(recoveryRemovesAt(NOW), NOW)).toBe(
			RECOVERY_WAIT_DAYS
		);
	});

	test("days left round up and never go below zero", () => {
		const removesAt = recoveryRemovesAt(NOW);
		expect(recoveryDaysLeft(removesAt, NOW + 36 * 3_600_000)).toBe(6);
		expect(recoveryDaysLeft(removesAt, NOW + 30 * 86_400_000)).toBe(0);
		expect(recoveryDaysLeft("nonsense", NOW)).toBe(0);
	});
});

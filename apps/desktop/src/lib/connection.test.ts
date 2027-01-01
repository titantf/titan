/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { connectionText } from "./connection";
import { signInErrorText } from "./sign-in-error";
import { errorDetail, errorMessage } from "./tauri";

const AT = Date.parse("2026-12-16T12:00:00Z");
const AGAIN = "Something went wrong. Try again.";
const OFFLINE = /^You're offline\. Last updated .*12:00.*\.$/u;
const PLAIN_SENTENCE = /^[A-Z][^_{}]+\.$/u;

describe("connectionText", () => {
	test("says nothing while online", () => {
		const online = { state: "online", updatedAt: null } as const;
		expect(connectionText(online, true, "UTC")).toBeNull();
		expect(connectionText(online, false, "UTC")).toBeNull();
	});

	test("says what is wrong and how old the lists are", () => {
		const offline = { state: "offline", updatedAt: AT } as const;
		expect(connectionText(offline, false, "UTC")).toMatch(OFFLINE);
		expect(connectionText(offline, true, "UTC")).toStartWith(
			"Can't reach titan.tf right now."
		);
	});

	test("without a saved copy there is no time to show", () => {
		expect(
			connectionText({ state: "down", updatedAt: null }, true, "UTC")
		).toBe("titan.tf is down right now.");
	});
});

describe("errors", () => {
	test("the launcher's own errors keep their words and details", () => {
		const error = {
			code: "IO",
			detail: "rename a.vpk: os error 5",
			message: "The drive is full. Free up some space and try again.",
		};
		expect(errorMessage(error)).toBe(error.message);
		expect(errorDetail(error)).toBe(error.detail);
	});

	test("anything else never reaches the screen", () => {
		for (const raw of [
			undefined,
			null,
			"boom",
			{},
			new TypeError("x is undefined"),
			{ message: "no code" },
		]) {
			expect(errorMessage(raw)).toBe(AGAIN);
			expect(errorDetail(raw)).toBeNull();
		}
	});

	test("a sign-in code never shows", () => {
		for (const code of [
			"expired",
			"unreachable",
			"unreadable",
			"exchange_failed",
			"toString",
			"",
		]) {
			expect(signInErrorText(code)).toMatch(PLAIN_SENTENCE);
		}
	});
});

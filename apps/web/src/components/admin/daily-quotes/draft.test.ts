/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import {
	DAILY_QUOTE_LIMITS,
	type StaffDailyQuote,
} from "@hype/contracts/daily-quotes";

import { quoteDraftErrors, quoteDraftOf, quoteInputOf } from "./draft";

const QUOTE: StaffDailyQuote = {
	enabled: false,
	id: "a".repeat(24),
	lastShownOn: "2026-12-24",
	speaker: "Medic",
	text: "The sound of progress, my friend.",
	today: true,
	version: "2026-12-24T08:00:00.000Z",
};

describe("quote form", () => {
	test("starts from the quote and sends only what the API takes", () => {
		expect(quoteInputOf(quoteDraftOf(QUOTE))).toEqual({
			enabled: false,
			speaker: "Medic",
			text: "The sound of progress, my friend.",
		});
		expect(quoteDraftOf().enabled).toBe(true);
	});

	test("trims what staff typed", () => {
		const draft = { enabled: true, speaker: " Spy ", text: " Tell no one. " };
		expect(quoteDraftErrors(draft)).toEqual({ speaker: null, text: null });
		expect(quoteInputOf(draft)).toEqual({
			enabled: true,
			speaker: "Spy",
			text: "Tell no one.",
		});
	});

	test("names each mistake", () => {
		const errors = quoteDraftErrors({
			enabled: true,
			speaker: "  ",
			text: "é".repeat(DAILY_QUOTE_LIMITS.text),
		});
		expect(errors.speaker).toBe("This field is required.");
		expect(errors.text).toContain(`${DAILY_QUOTE_LIMITS.text} characters`);
		expect(
			quoteDraftErrors({ ...quoteDraftOf(QUOTE), text: "{red}Hi" }).text
		).toContain("plain text");
	});
});

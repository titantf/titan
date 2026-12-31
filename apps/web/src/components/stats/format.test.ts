import { expect, test } from "bun:test";

import { formatDateTime, togetherLabel } from "./format";

test("time together is in words, also when there is none", () => {
	expect(togetherLabel(undefined)).toBe("None");
	expect(togetherLabel(59)).toBe("None");
	expect(togetherLabel(45 * 60)).toBe("45 min");
	expect(togetherLabel(12 * 3600)).toBe("12 h");
});

test("a time the server renders too is UTC until the page has hydrated", () => {
	expect(formatDateTime("2026-12-29T00:20:00.000Z", "UTC")).toBe(
		"29 Dec 2026, 00:20"
	);
});

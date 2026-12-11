/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { guildEst } from "./guilds-est";

// Wednesday 2 December 2026, 14:00 UTC.
const NOW = Date.UTC(2026, 11, 2, 14);

describe("a guild's Est. line", () => {
	test("is the month and year the guild was created", () => {
		expect(guildEst("2026-12-02T08:15:00.000Z", NOW)).toEqual({
			full: "Established 2 December 2026",
			iso: "2026-12-02T08:15:00.000Z",
			label: "Est. Dec 2026",
			short: "Dec 2026",
		});
	});

	test("takes a Date or a number as well as an ISO string", () => {
		const ms = Date.UTC(2025, 4, 17);
		expect(guildEst(ms, NOW)?.label).toBe("Est. May 2025");
		expect(guildEst(new Date(ms), NOW)?.full).toBe("Established 17 May 2025");
	});

	test("reads the date in UTC, the same on every clock", () => {
		// 31 December 23:30 UTC is already 1 January in Singapore.
		expect(guildEst("2025-12-31T23:30:00.000Z", NOW)?.label).toBe(
			"Est. Dec 2025"
		);
	});

	test("is absent when the date is missing or cannot be right", () => {
		expect(guildEst(null, NOW)).toBeNull();
		expect(guildEst(undefined, NOW)).toBeNull();
		expect(guildEst("", NOW)).toBeNull();
		expect(guildEst("not a date", NOW)).toBeNull();
		// The API sends 1970 for a row without a creation date.
		expect(guildEst(new Date(0).toISOString(), NOW)).toBeNull();
		expect(guildEst("2007-10-09T23:59:59.000Z", NOW)).toBeNull();
		expect(guildEst("2012-06-01T00:00:00.000Z", NOW)?.label).toBe(
			"Est. Jun 2012"
		);
		expect(guildEst(NOW + 3 * 86_400_000, NOW)).toBeNull();
	});

	test("allows a day of clock drift between server and browser", () => {
		expect(guildEst(NOW + 3_600_000, NOW)?.label).toBe("Est. Dec 2026");
	});
});

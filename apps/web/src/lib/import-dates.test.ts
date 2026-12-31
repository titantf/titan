// Every date formatter of the web app on import-shaped values: a campaign
// without dates (the API sends ""), a challenge without unlockAt (null), a
// field missing from the row (undefined) and a garbled legacy value. None may
// throw ("RangeError: Invalid time value" took down /admin/progression).
import { describe, expect, test } from "bun:test";

import { formatDateTime as casinoDateTime } from "@/components/casino/format";
import { formatDateTime as challengeDateTime } from "@/components/challenges/utils";
import {
	formatDate as eventDate,
	formatDateTime as eventDateTime,
	formatTime as eventTime,
} from "@/components/events/utils";
import {
	formatLongDate,
	formatDateTime as progressionDateTime,
} from "@/components/progression/format";
import { formatDateTime as statsDateTime } from "@/components/stats/format";
import { formatDate, formatDateTime, timeAgo } from "@/lib/format";
import { safeDateFormat, UNKNOWN_DATE, validDate } from "@/lib/utc";

const MISSING = ["", null, undefined, "0000-00-00 00:00:00", "not a date"];
const REAL = "2018-06-30T00:00:00.000Z";
// In the viewer's zone with its label (#960): "… UTC", "… SGT", "… UTC+5:30".
const CASINO_REAL = /2018.* (?:[A-Z]{2,5}|UTC[+-][\d:]+)$/;

describe("validDate / safeDateFormat", () => {
	test("empty and invalid values give null, real ones a Date", () => {
		for (const value of MISSING) {
			expect(validDate(value)).toBeNull();
		}
		expect(validDate(new Date(Number.NaN))).toBeNull();
		expect(validDate(REAL)?.toISOString()).toBe(REAL);
	});

	test("a wrapped formatter prints Unknown or the given fallback", () => {
		const fmt = safeDateFormat(
			new Intl.DateTimeFormat("en-US", { timeZone: "UTC", year: "numeric" })
		);
		expect(fmt.format(REAL)).toBe("2018");
		expect(fmt.format("")).toBe(UNKNOWN_DATE);
		expect(
			safeDateFormat(new Intl.DateTimeFormat("en-US"), "-").format(null)
		).toBe("-");
	});
});

describe("formatters on import-shaped rows", () => {
	test("campaign dates of the progression pages", () => {
		expect(formatLongDate("")).toBe("Unknown");
		expect(formatLongDate(null)).toBe("Unknown");
		expect(formatLongDate(REAL)).toBe("30 Jun 2018");
		expect(progressionDateTime(undefined)).toBe("Unknown");
	});

	test("site-wide formatters keep their empty mark and never throw", () => {
		for (const value of MISSING) {
			expect(() => formatDate(value)).not.toThrow();
			expect(() => formatDateTime(value)).not.toThrow();
		}
		expect(formatDate("not a date")).toBe("Unknown");
		expect(timeAgo("not a date")).toBe("");
		expect(timeAgo(null)).toBe("");
	});

	test("feature formatters print Unknown for a missing date", () => {
		for (const value of ["", "not a date"]) {
			expect(casinoDateTime(value)).toBe("Unknown");
			expect(challengeDateTime(value)).toBe("Unknown");
			expect(eventDate(value)).toBe("Unknown");
			expect(eventTime(value)).toBe("Unknown");
			expect(eventDateTime(value)).toBe("Unknown");
			expect(statsDateTime(value)).toBe("Unknown");
		}
		expect(casinoDateTime(null)).toBe("Unknown");
		expect(casinoDateTime(REAL)).toMatch(CASINO_REAL);
	});
});

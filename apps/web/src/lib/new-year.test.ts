/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	claimMidnight,
	FIRST_ZONE,
	LAST_ZONE,
	LATE_MS,
	midnightNow,
	midnightsOf,
	NEW_YEAR_AUTO,
	NEW_YEAR_SHOWN_KEY,
	newYearLine,
	newYearLook,
	ownMidnight,
	PLACES,
	parseNewYearPreview,
	placesOf,
	previewMidnight,
	type ShownStorage,
	untilNextMidnight,
	yearNear,
	zoneMidnight,
} from "@/lib/new-year";
import { newYearWait } from "@/lib/new-year-gate";

const utc = (iso: string) => Date.parse(`${iso}Z`);
const HOUR = 3_600_000;

const PURE = join(
	import.meta.dir,
	"../../../../game/tf/addons/sourcemod/scripting/titan-seasonal/newyear_pure.sp"
);
const PLACES_TABLE = /g_sNYPlaces\[[^=]*=\s*\{([\s\S]*?)\};/;
const QUOTED = /"([^"]+)"/g;

describe("the zones", () => {
	test("have the places of the game servers' show", () => {
		const table = readFileSync(PURE, "utf8").match(PLACES_TABLE)?.[1] ?? "";
		const game = [...table.matchAll(QUOTED)].map(([, row]) => row?.split("|"));
		expect(game).toEqual(PLACES.map((row) => [...row]));
	});

	test("run from UTC+14 to UTC-12, one row each", () => {
		expect(PLACES).toHaveLength(FIRST_ZONE - LAST_ZONE + 1);
		expect(zoneMidnight(2027, FIRST_ZONE)).toBe(utc("2026-12-31T10:00:00"));
		expect(zoneMidnight(2027, LAST_ZONE)).toBe(utc("2027-01-01T12:00:00"));
	});

	test("read as words", () => {
		expect(placesOf(14)).toBe("Kiritimati");
		expect(placesOf(9)).toBe("Tokyo and Seoul");
		expect(placesOf(8)).toBe("Singapore, Hong Kong and Perth");
		expect(placesOf(-12)).toBe("Baker Island");
		expect(placesOf(-13)).toBe("");
	});

	// Both provinces stopped changing their clocks in 2026. Written out, not
	// read from Intl: its zone data can be older than that.
	test("name Calgary and Vancouver at their own midnight", () => {
		expect(placesOf(-6)).toBe("Chicago, Mexico City and Calgary");
		expect(placesOf(-7)).toBe("Denver and Vancouver");
		expect(placesOf(-8)).toBe("Los Angeles");
	});
});

describe("the visitor's own midnight", () => {
	test("is one of the 27 in a whole-hour zone", () => {
		const all = midnightsOf(2027, "Asia/Singapore");
		expect(all).toHaveLength(27);
		expect(all.filter(({ own }) => own)).toEqual([
			{ at: utc("2026-12-31T16:00:00"), hours: 8, own: true, year: 2027 },
		]);
	});

	test("comes on top on the half or quarter hour, in its place", () => {
		for (const [zone, at] of [
			["Asia/Kolkata", "2026-12-31T18:30:00"],
			["Asia/Kathmandu", "2026-12-31T18:15:00"],
			["Australia/Adelaide", "2026-12-31T13:30:00"],
		] as const) {
			const all = midnightsOf(2027, zone);
			expect(all).toHaveLength(28);
			expect(all.find(({ own }) => own)).toEqual({
				at: utc(at),
				hours: null,
				own: true,
				year: 2027,
			});
			const times = all.map((midnight) => midnight.at);
			expect(times).toEqual([...times].sort((a, b) => a - b));
		}
	});

	test("goes by the clocks of that day, summer time included", () => {
		expect(ownMidnight(2027, "America/New_York")).toBe(
			utc("2027-01-01T05:00:00")
		);
		expect(ownMidnight(2027, "Australia/Sydney")).toBe(
			utc("2026-12-31T13:00:00")
		);
	});
});

describe("which midnight it is", () => {
	const tokyo = utc("2026-12-31T15:00:00");

	test("from the stroke until LATE_MS after it", () => {
		expect(midnightNow(tokyo - 1, "Europe/Paris")).toBeNull();
		expect(midnightNow(tokyo, "Europe/Paris")).toEqual({
			at: tokyo,
			hours: 9,
			own: false,
			year: 2027,
		});
		expect(midnightNow(tokyo + LATE_MS - 1, "Europe/Paris")?.at).toBe(tokyo);
		expect(midnightNow(tokyo + LATE_MS, "Europe/Paris")).toBeNull();
	});

	test("none on another day", () => {
		expect(midnightNow(utc("2026-12-23T15:00:00"), "UTC")).toBeNull();
		expect(midnightNow(utc("2027-07-01T00:00:00"), "UTC")).toBeNull();
	});

	test("counts down to the next one, across the year's end", () => {
		expect(untilNextMidnight(tokyo - 5000, "UTC")).toBe(5000);
		expect(untilNextMidnight(tokyo, "UTC")).toBe(HOUR);
		expect(untilNextMidnight(utc("2027-01-01T11:30:00"), "UTC")).toBe(HOUR / 2);
		expect(untilNextMidnight(utc("2027-01-01T12:00:00"), "UTC")).toBeNull();
	});

	test("yearNear is the year coming, or the one just begun", () => {
		expect(yearNear(utc("2026-12-31T23:59:59"))).toBe(2027);
		expect(yearNear(utc("2027-01-01T00:00:00"))).toBe(2027);
	});
});

describe("the look", () => {
	test("covers the visitor's own 31 December and 1 January", () => {
		const zone = "Asia/Singapore";
		expect(newYearLook(utc("2026-12-30T15:59:59"), zone)).toBeNull();
		expect(newYearLook(utc("2026-12-30T16:00:00"), zone)).toBe(2027);
		expect(newYearLook(utc("2027-01-01T15:59:59"), zone)).toBe(2027);
		expect(newYearLook(utc("2027-01-01T16:00:00"), zone)).toBeNull();
	});

	test("stays until the last midnight on Earth", () => {
		// 2 January already in Kiritimati (UTC+14).
		const zone = "Pacific/Kiritimati";
		expect(newYearLook(utc("2027-01-01T12:01:00"), zone)).toBe(2027);
		expect(newYearLook(utc("2027-01-01T12:02:00"), zone)).toBeNull();
	});
});

describe("newYearWait: when the chunk loads", () => {
	test("from 30 Dec 10:00 UTC to 2 Jan 12:00 UTC", () => {
		expect(newYearWait(utc("2026-12-30T09:59:00"))).toBe(60_000);
		expect(newYearWait(utc("2026-12-30T10:00:00"))).toBe(0);
		expect(newYearWait(utc("2027-01-01T00:00:00"))).toBe(0);
		expect(newYearWait(utc("2027-01-02T11:59:59"))).toBe(0);
		expect(newYearWait(utc("2027-01-02T12:00:00"))).toBeGreaterThan(
			300 * 24 * HOUR
		);
	});

	test("covers the look of every zone", () => {
		for (const zone of [
			"Pacific/Kiritimati",
			"Asia/Kolkata",
			"Pacific/Pago_Pago",
			"Etc/GMT+12",
		]) {
			for (
				let now = utc("2026-12-29T00:00:00");
				now < utc("2027-01-04T00:00:00");
				now += HOUR
			) {
				if (newYearLook(now, zone) !== null) {
					expect(newYearWait(now)).toBe(0);
				}
			}
		}
	});
});

describe("claimMidnight", () => {
	const memory = (start?: string) => {
		const saved = new Map<string, string>();
		if (start !== undefined) {
			saved.set(NEW_YEAR_SHOWN_KEY, start);
		}
		const store: ShownStorage = {
			getItem: (key) => saved.get(key) ?? null,
			setItem: (key, value) => {
				saved.set(key, value);
			},
		};
		return store;
	};
	const at = zoneMidnight(2027, 9);

	test("once per browser, and again for the next midnight", () => {
		const store = memory();
		expect(claimMidnight(store, at)).toBe(true);
		expect(claimMidnight(store, at)).toBe(false);
		expect(claimMidnight(store, at + HOUR)).toBe(true);
		expect(claimMidnight(store, at)).toBe(false);
	});

	test("a wrong stored value does not stop it", () => {
		expect(claimMidnight(memory(String(at + 400 * 24 * HOUR)), at)).toBe(true);
		expect(claimMidnight(memory("not a time"), at)).toBe(true);
	});

	test("works without storage", () => {
		expect(claimMidnight(null, at)).toBe(true);
		const blocked = {
			getItem: () => {
				throw new Error("blocked");
			},
			setItem: () => undefined,
		};
		expect(claimMidnight(blocked, at)).toBe(true);
	});
});

describe("the line", () => {
	const at = 0;

	test("names the places of another zone", () => {
		expect(newYearLine({ at, hours: 9, own: false, year: 2027 })).toEqual({
			detail: "Happy New Year!",
			title: "It's 2027 in Tokyo and Seoul",
		});
	});

	test("greets the visitor at their own", () => {
		expect(newYearLine({ at, hours: 8, own: true, year: 2027 })).toEqual({
			detail: "It's midnight for you, and in Singapore, Hong Kong and Perth",
			title: "Happy New Year 2027!",
		});
		expect(newYearLine({ at, hours: null, own: true, year: 2027 })).toEqual({
			detail: "It's midnight for you",
			title: "Happy New Year 2027!",
		});
	});
});

describe("?new-year= preview", () => {
	test("reads a year, a year with a zone, and auto", () => {
		expect(parseNewYearPreview("2027")).toEqual({ hours: null, year: 2027 });
		expect(parseNewYearPreview("2027:9")).toEqual({ hours: 9, year: 2027 });
		expect(parseNewYearPreview("2027:-5")).toEqual({ hours: -5, year: 2027 });
		// `2027:+9` in an address arrives with a space.
		expect(parseNewYearPreview("2027: 9")).toEqual({ hours: 9, year: 2027 });
		expect(parseNewYearPreview(" AUTO ")).toBe(NEW_YEAR_AUTO);
	});

	test("ignores anything else", () => {
		for (const raw of [null, undefined, "", "1", "2027:15", "2027:-13", "x"]) {
			expect(parseNewYearPreview(raw)).toBeNull();
		}
	});

	test("plays the visitor's own midnight, or the zone's", () => {
		expect(
			previewMidnight({ hours: null, year: 2027 }, "Asia/Singapore")
		).toMatchObject({ hours: 8, own: true });
		expect(
			previewMidnight({ hours: 9, year: 2027 }, "Asia/Singapore")
		).toMatchObject({ hours: 9, own: false });
	});
});

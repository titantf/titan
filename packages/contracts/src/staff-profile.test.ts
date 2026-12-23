/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { ADMIN_XP_SOURCES } from "./admin-xp";
import {
	STAFF_XP_SERIES,
	STAFF_XP_SERIES_LABELS,
	staffXpSeriesOf,
} from "./staff-profile";

describe("staffXpSeriesOf", () => {
	test("events have a series of their own, with a name", () => {
		expect(staffXpSeriesOf("event")).toBe("events");
		expect(STAFF_XP_SERIES_LABELS.events).toBe("Events hosted");
	});

	test("small sources share one", () => {
		expect(staffXpSeriesOf("kick")).toBe("other");
		expect(staffXpSeriesOf("gallery")).toBe("other");
	});

	test("every series is some source's", () => {
		expect(new Set(ADMIN_XP_SOURCES.map(staffXpSeriesOf))).toEqual(
			new Set(STAFF_XP_SERIES)
		);
	});
});

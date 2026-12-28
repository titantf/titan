/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { StaffEventRow } from "@hype/contracts/staff-events-news";

import { formatViewerDateTime } from "@/lib/utc";

import {
	approvedText,
	durationText,
	lengthNote,
	STATE_PILL,
	seriesNote,
	shownDate,
} from "./format";

const row = (over: Partial<StaffEventRow> = {}): StaffEventRow => ({
	allDay: false,
	banner: "",
	canEdit: false,
	canRemove: true,
	counts: { maybe: 0, no: 0, yes: 0 },
	createdAt: "2026-11-30T00:00:00.000Z",
	deleted: false,
	endAt: "2026-12-01T05:00:00.000Z",
	host: null,
	id: "a".repeat(24),
	pending: false,
	remarks: "",
	reviewedAt: null,
	reviewedBy: null,
	series: null,
	startAt: "2026-12-01T03:00:00.000Z",
	state: "upcoming",
	title: "Event",
	...over,
});

describe("staff events list wording", () => {
	test("series note names the rhythm and the number of dates", () => {
		const series = {
			dates: 6,
			firstCancelled: false,
			interval: "week",
			next: null,
			upcoming: 0,
		};
		expect(seriesNote({ ...series, interval: "week" })).toBe(
			"Repeats weekly, 6 dates"
		);
		expect(seriesNote({ ...series, dates: 1, interval: "day" })).toBe(
			"Repeats daily, 1 date"
		);
		expect(seriesNote({ ...series, interval: "month" })).toBe(
			"Repeats monthly, 6 dates"
		);
		expect(seriesNote({ ...series, interval: "year" })).toBe(
			"Repeats yearly, 6 dates"
		);
	});

	test("durations read in hours and minutes", () => {
		expect(durationText(45 * 60_000)).toBe("45 min");
		expect(durationText(2 * 3_600_000)).toBe("2 h");
		expect(durationText(90 * 60_000)).toBe("1 h 30 min");
		expect(durationText(1000)).toBe("1 min");
	});

	test("length note: duration under a day, else the viewer's end time", () => {
		const startAt = "2026-12-01T03:00:00.000Z";
		expect(lengthNote({ endAt: "2026-12-01T05:30:00.000Z", startAt })).toBe(
			"2 h 30 min"
		);
		expect(lengthNote({ endAt: "2026-12-03T14:00:00.000Z", startAt })).toBe(
			`Until ${formatViewerDateTime("2026-12-03T14:00:00.000Z")}`
		);
		expect(lengthNote({ allDay: true, endAt: startAt, startAt })).toBe(
			"All day"
		);
		expect(lengthNote({ endAt: null, startAt })).toBe("No end time");
	});

	test("a series shows its next date, a single event its own", () => {
		expect(shownDate(row())).toEqual({
			allDay: false,
			endAt: "2026-12-01T05:00:00.000Z",
			next: false,
			startAt: "2026-12-01T03:00:00.000Z",
		});
		const next = {
			endAt: "2026-12-08T05:00:00.000Z",
			id: "b".repeat(24),
			startAt: "2026-12-08T03:00:00.000Z",
		};
		const series = {
			dates: 4,
			firstCancelled: false,
			interval: "week" as const,
			next,
			upcoming: 2,
		};
		expect(shownDate(row({ series }))).toEqual({
			allDay: false,
			endAt: next.endAt,
			next: true,
			startAt: next.startAt,
		});
		// The first date itself is the next one: nothing to point at.
		const first = { ...series, next: { ...next, id: "a".repeat(24) } };
		expect(shownDate(row({ series: first })).next).toBe(false);
	});

	test("every state has a pill with its own word and tone", () => {
		expect(STATE_PILL.pending).toEqual({ label: "Needs review", tone: "wait" });
		expect(STATE_PILL.upcoming.tone).toBe("good");
		expect(STATE_PILL.live).toEqual({ label: "Live now", tone: "accent" });
		expect(STATE_PILL.past.tone).toBe("neutral");
		expect(STATE_PILL.removed.tone).toBe("bad");
	});

	test("the approve toast says how many dates went public", () => {
		expect(approvedText(1)).toBe("Event approved");
		expect(approvedText(6)).toBe("Approved all 6 dates");
	});
});

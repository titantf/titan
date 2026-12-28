/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	type CalendarEvent,
	googleCalendarUrl,
	icsFile,
	outlookCalendarUrl,
} from "./calendar-links";

const NOW = new Date("2026-12-01T00:00:00Z");
/** All day on 21 December in Singapore: it starts at midnight there. */
const ALL_DAY: CalendarEvent = {
	allDay: true,
	description: "",
	endsAt: "2026-12-21T16:00:00.000Z",
	id: "e1",
	location: "",
	startAt: "2026-12-20T16:00:00.000Z",
	title: "Open day",
	url: "https://titan.tf/events/e1",
};
const param = (url: string, name: string) =>
	new URL(url).searchParams.get(name);

describe("an all-day event", () => {
	test("is saved on the day its page shows", () => {
		const zone = "Asia/Singapore";
		expect(param(googleCalendarUrl(ALL_DAY, zone), "dates")).toBe(
			"20261221/20261222"
		);
		const outlook = outlookCalendarUrl(ALL_DAY, zone);
		expect(param(outlook, "startdt")).toBe("2026-12-21");
		expect(param(outlook, "enddt")).toBe("2026-12-22");
		const ics = icsFile(ALL_DAY, NOW, zone);
		expect(ics).toContain("DTSTART;VALUE=DATE:20261221");
		expect(ics).toContain("DTEND;VALUE=DATE:20261222");
	});

	test("follows the zone of the viewer", () => {
		expect(param(googleCalendarUrl(ALL_DAY, "UTC"), "dates")).toBe(
			"20261220/20261221"
		);
	});
});

test("an event with a time keeps its times in UTC", () => {
	const timed = { ...ALL_DAY, allDay: false, endsAt: "2026-12-20T18:00:00Z" };
	expect(param(googleCalendarUrl(timed, "Asia/Singapore"), "dates")).toBe(
		"20261220T160000Z/20261220T180000Z"
	);
});

test("long lines are cut between whole characters, at 75 bytes at most", () => {
	for (const title of [
		"a".repeat(200),
		`${"a".repeat(61)}${"🎄".repeat(20)}`,
		"冬のイベント".repeat(20),
	]) {
		const ics = icsFile({ ...ALL_DAY, title }, NOW, "UTC");
		for (const line of ics.split("\r\n")) {
			const bytes = new TextEncoder().encode(line);
			expect(bytes.length).toBeLessThanOrEqual(75);
			// Half a character would come back as another one.
			expect(new TextDecoder().decode(bytes)).toBe(line);
		}
		expect(ics.replaceAll("\r\n ", "")).toContain(`SUMMARY:${title}\r\n`);
	}
});

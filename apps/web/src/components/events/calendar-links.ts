/**
 * "Add to calendar" for an event page (#1059): a Google Calendar link, an
 * Outlook link and an .ics file (Apple Calendar and every other app), each
 * with the event's times in UTC so the calendar shows them in its own zone.
 * The .ics carries a reminder 30 minutes before, like the site's own. An
 * all-day event has a day and no time: the day its page shows this viewer.
 */

import { toViewerInput } from "@/lib/utc";
import { viewerZone } from "@/lib/zone";

const DAY_MS = 86_400_000;
/** The longest line of an .ics file, in bytes (RFC 5545). */
const FOLD = 75;
const NEWLINE_RE = /\r?\n/g;
const FILE_NAME_UNSAFE_RE = /[^\w -]+/g;

export interface CalendarEvent {
	allDay: boolean;
	description: string;
	/** When it is over (the API's `endsAt`). */
	endsAt: string;
	id: string;
	location: string;
	startAt: string;
	title: string;
	/** The event page, absolute. */
	url: string;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** 20261221T120000Z */
const utcStamp = (d: Date) =>
	`${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;

/** The day an all-day event is on in `zone`, and the day after: 2026-12-21. */
function allDaySpan(e: CalendarEvent, zone: string) {
	const start = toViewerInput(e.startAt, zone).slice(0, 10);
	const next = new Date(Date.parse(start) + DAY_MS);
	return { end: next.toISOString().slice(0, 10), start };
}

/** 20261221 */
const compact = (day: string) => day.replaceAll("-", "");

function span(e: CalendarEvent): { end: Date; start: Date } {
	const start = new Date(e.startAt);
	const end = new Date(e.endsAt);
	return {
		end: end > start ? end : new Date(start.getTime() + 3_600_000),
		start,
	};
}

const details = (e: CalendarEvent) =>
	[e.description.trim(), e.url].filter(Boolean).join("\n\n");

export function googleCalendarUrl(
	e: CalendarEvent,
	zone = viewerZone()
): string {
	const { end, start } = span(e);
	const days = e.allDay ? allDaySpan(e, zone) : null;
	const dates = days
		? `${compact(days.start)}/${compact(days.end)}`
		: `${utcStamp(start)}/${utcStamp(end)}`;
	return `https://calendar.google.com/calendar/render?${new URLSearchParams({
		action: "TEMPLATE",
		dates,
		details: details(e),
		location: e.location,
		text: e.title,
	})}`;
}

export function outlookCalendarUrl(
	e: CalendarEvent,
	zone = viewerZone()
): string {
	const { end, start } = span(e);
	const days = e.allDay ? allDaySpan(e, zone) : null;
	return `https://outlook.live.com/calendar/0/action/compose?${new URLSearchParams(
		{
			allday: e.allDay ? "true" : "false",
			body: details(e),
			enddt: days?.end ?? end.toISOString(),
			location: e.location,
			path: "/calendar/action/compose",
			rru: "addevent",
			startdt: days?.start ?? start.toISOString(),
			subject: e.title,
		}
	)}`;
}

/** Text as an .ics value: backslash, comma, semicolon and new lines escaped. */
const icsText = (value: string) =>
	value
		.replaceAll("\\", "\\\\")
		.replaceAll(";", "\\;")
		.replaceAll(",", "\\,")
		.replaceAll(NEWLINE_RE, "\\n");

/**
 * Long lines folded as the format asks (a space starts each follow-on line).
 * It counts bytes, and a character is never cut in two.
 */
function fold(line: string): string {
	const encoder = new TextEncoder();
	let folded = "";
	let size = 0;
	for (const char of line) {
		const bytes = encoder.encode(char).length;
		if (size + bytes > FOLD) {
			folded += "\r\n ";
			size = 1;
		}
		folded += char;
		size += bytes;
	}
	return folded;
}

export function icsFile(
	e: CalendarEvent,
	now = new Date(),
	zone = viewerZone()
): string {
	const { end, start } = span(e);
	const days = e.allDay ? allDaySpan(e, zone) : null;
	const when = days
		? [
				`DTSTART;VALUE=DATE:${compact(days.start)}`,
				`DTEND;VALUE=DATE:${compact(days.end)}`,
			]
		: [`DTSTART:${utcStamp(start)}`, `DTEND:${utcStamp(end)}`];
	const lines = [
		"BEGIN:VCALENDAR",
		"VERSION:2.0",
		"PRODID:-//titan.tf//Events//EN",
		"CALSCALE:GREGORIAN",
		"METHOD:PUBLISH",
		"BEGIN:VEVENT",
		`UID:${e.id}@titan.tf`,
		`DTSTAMP:${utcStamp(now)}`,
		...when,
		`SUMMARY:${icsText(e.title)}`,
		`DESCRIPTION:${icsText(details(e))}`,
		...(e.location ? [`LOCATION:${icsText(e.location)}`] : []),
		`URL:${e.url}`,
		"BEGIN:VALARM",
		"ACTION:DISPLAY",
		`DESCRIPTION:${icsText(e.title)}`,
		"TRIGGER:-PT30M",
		"END:VALARM",
		"END:VEVENT",
		"END:VCALENDAR",
	];
	return `${lines.map(fold).join("\r\n")}\r\n`;
}

/** Saves the event's .ics (Apple Calendar opens it; so does every other app). */
export function downloadIcs(e: CalendarEvent): void {
	const blob = new Blob([icsFile(e)], { type: "text/calendar;charset=utf-8" });
	const href = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = href;
	a.download = `${e.title.replaceAll(FILE_NAME_UNSAFE_RE, "").trim() || "event"}.ics`;
	document.body.append(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(href), 1000);
}

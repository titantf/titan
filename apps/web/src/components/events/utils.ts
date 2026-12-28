import { timeAgo } from "@/lib/format";
import { safeDateFormat } from "@/lib/utc";
import { zonedFormat, zoneLabel } from "@/lib/zone";

import type { EventItem, RsvpResponse } from "./types";

const DAY_MS = 86_400_000;

// Every event time shows in the viewer's zone (lib/zone.ts, #960).
const dateFmt = safeDateFormat(
	zonedFormat("en-GB", {
		day: "numeric",
		month: "short",
		year: "numeric",
	})
);
const timeFmt = safeDateFormat(
	zonedFormat("en-US", {
		hour: "numeric",
		minute: "2-digit",
	})
);
const dateTimeFmt = safeDateFormat(
	zonedFormat("en-GB", {
		day: "2-digit",
		hour: "numeric",
		hour12: true,
		minute: "2-digit",
		month: "short",
		year: "2-digit",
	})
);

const longDayFmt = safeDateFormat(
	zonedFormat("en-GB", { day: "numeric", month: "long", weekday: "long" })
);
const shortDayFmt = safeDateFormat(
	zonedFormat("en-GB", { day: "numeric", month: "short", weekday: "short" })
);
const monthFmt = safeDateFormat(zonedFormat("en-US", { month: "short" }));
const dayNumberFmt = safeDateFormat(zonedFormat("en-US", { day: "numeric" }));

export const formatDate = (d: Date | string) => dateFmt.format(new Date(d));
/** "Saturday 21 December", in the viewer's zone. */
export const formatLongDay = (d: Date | string) =>
	longDayFmt.format(new Date(d));
/** "Sat 21 Dec", in the viewer's zone. */
export const formatShortDay = (d: Date | string) =>
	shortDayFmt.format(new Date(d));
/** The calendar tile of a date: "Dec" and "21", in the viewer's zone. */
export const dateTile = (d: Date | string) => ({
	day: dayNumberFmt.format(new Date(d)),
	month: monthFmt.format(new Date(d)),
});
export const formatTime = (d: Date | string) => timeFmt.format(new Date(d));
export const formatDateTime = (d: Date | string) =>
	dateTimeFmt.format(new Date(d));

// The wall clock in the viewer's zone, so "same day" and "midnight" agree
// with the dates and times printed.
const WALL = zonedFormat("en-CA", {
	day: "2-digit",
	hour: "2-digit",
	hourCycle: "h23",
	minute: "2-digit",
	month: "2-digit",
	second: "2-digit",
	year: "numeric",
});
const wall = (d: Date) => {
	const parts = WALL.formatToParts(d);
	const part = (type: Intl.DateTimeFormatPartTypes) =>
		parts.find((p) => p.type === type)?.value ?? "";
	return {
		day: `${part("year")}-${part("month")}-${part("day")}`,
		time: `${part("hour")}:${part("minute")}:${part("second")}`,
	};
};
const isMidnight = (d: Date) => wall(d).time === "00:00:00";
const sameDay = (a: Date, b: Date) => wall(a).day === wall(b).day;

/** Legacy date display rules (all-day / same-day / whole days / other). */
export function formatEventRange(e: {
	allDay: boolean;
	endAt: string | null;
	startAt: string;
}): string {
	const start = new Date(e.startAt);
	if (e.allDay || !e.endAt) {
		return e.allDay ? formatDate(start) : formatDateTime(start);
	}
	const end = new Date(e.endAt);
	if (sameDay(start, end)) {
		return `${formatDate(start)} · ${formatTime(start)} → ${formatTime(end)}`;
	}
	if (isMidnight(start) && isMidnight(end)) {
		const lastDay = new Date(end.getTime() - 1);
		return sameDay(start, lastDay)
			? formatDate(start)
			: `${formatDate(start)} → ${formatDate(lastDay)}`;
	}
	return `${formatDateTime(start)} → ${formatDateTime(end)}`;
}

/**
 * The event's two time lines on its page: the day, then the hours with the
 * viewer's zone ("8:00 PM to 10:00 PM SGT").
 */
export function whenLines(e: {
	allDay: boolean;
	endAt: string | null;
	startAt: string;
}): { day: string; hours: string } {
	const start = new Date(e.startAt);
	const zone = zoneLabel(start);
	const inZone = zone ? ` ${zone}` : "";
	if (e.allDay) {
		return { day: formatLongDay(start), hours: "All day" };
	}
	if (!e.endAt) {
		return {
			day: formatLongDay(start),
			hours: `${formatTime(start)}${inZone}`,
		};
	}
	const end = new Date(e.endAt);
	if (sameDay(start, end)) {
		return {
			day: formatLongDay(start),
			hours: `${formatTime(start)} to ${formatTime(end)}${inZone}`,
		};
	}
	if (isMidnight(start) && isMidnight(end)) {
		const lastDay = new Date(end.getTime() - 1);
		return {
			day: sameDay(start, lastDay)
				? formatLongDay(start)
				: `${formatShortDay(start)} to ${formatShortDay(lastDay)}`,
			hours: "All day",
		};
	}
	return {
		day: formatLongDay(start),
		hours: `${formatTime(start)} to ${formatShortDay(end)}, ${formatTime(end)}${inZone}`,
	};
}

/** When the event is over (an all-day event at 23:59 of its day), in ms. */
export function endTime(e: {
	allDay: boolean;
	endAt: string | null;
	startAt: string;
}): number {
	const start = new Date(e.startAt).getTime();
	if (e.allDay) {
		return start + DAY_MS - 60_000;
	}
	return e.endAt ? new Date(e.endAt).getTime() : start;
}

/** "Starts in 2 hours" / "Ends in 10 minutes" / "Ended 3 days ago". */
export function countdown(
	e: { allDay: boolean; endAt: string | null; startAt: string },
	now = Date.now()
): string {
	const start = new Date(e.startAt).getTime();
	const end = endTime(e); // legacy: an all-day event ends at 23:59
	if (now < start) {
		return `Starts ${timeAgo(start)}`;
	}
	if (now <= end) {
		return `Ends ${timeAgo(end)}`;
	}
	return `Ended ${timeAgo(end)}`;
}

/** What the page of an event without sign-up says until the event is over. */
export const joinLine = (e: { startAt: string }, now = Date.now()): string =>
	now < new Date(e.startAt).getTime()
		? "No sign-up needed. Join when it starts."
		: "No sign-up needed. Join now.";

/**
 * Whether a live event runs on every server: titan.tf's own (a season, an XP
 * bonus) with no server, link or sign-up. Any server is the way to join it.
 */
export const onEveryServer = (
	e: Pick<EventItem, "canRegister" | "host" | "link" | "live" | "serverIp">
): boolean => e.live && !(e.canRegister || e.host || e.link || e.serverIp);

export const RSVP_LABELS: Record<RsvpResponse, string> = {
	maybe: "Interested",
	no: "Can't go",
	yes: "Going",
};

export { steamConnectUrl } from "@/lib/steam-connect";

/** What an event without a banner of its own shows: the landing page's line-up. */
export const EVENT_PICTURE = "/landing/scenes/line-up.webp";

/** Hues of the cover of an event without a banner: Titan blue, teal, green, amber, red. */
const COVER_HUES = [245, 200, 160, 75, 28] as const;

/** The event's own one-hue cover, the same each time (a CSS image). */
export function coverGradient(id: string): string {
	let hash = 0;
	for (const ch of id) {
		hash = (hash * 31 + ch.charCodeAt(0)) % 360;
	}
	const hue = COVER_HUES[hash % COVER_HUES.length];
	return `linear-gradient(135deg, oklch(0.5 0.13 ${hue}) 0%, oklch(0.3 0.09 ${hue}) ${40 + (hash % 40)}%, oklch(0.17 0.04 ${hue}) 100%)`;
}

/** Start of the local day. */
export const startOfDay = (d: Date) =>
	new Date(d.getFullYear(), d.getMonth(), d.getDate());

export const addDays = (d: Date, n: number) =>
	new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

const stripWeekday = new Intl.DateTimeFormat("en-US", {
	timeZone: "UTC",
	weekday: "short",
});

/**
 * The seven days of the week strip, from the day of `now` where the viewer is.
 * `utc` uses the UTC day instead: the server does not know the viewer's time
 * zone, so the first render in the browser has to match the server's page.
 */
export function weekStrip(now: Date, utc = false) {
	const today = utc
		? [now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()]
		: [now.getFullYear(), now.getMonth(), now.getDate()];
	const [year = 0, month = 0, date = 1] = today;
	return Array.from({ length: 7 }, (_, i) => {
		const day = new Date(Date.UTC(year, month, date + i));
		return { day: day.getUTCDate(), weekday: stripWeekday.format(day) };
	});
}

/**
 * Event overlaps the local day [day, day+1). All-day events cover their day.
 * An event that ends at midnight is not on the day that starts then.
 */
export function onDay(e: EventItem, day: Date): boolean {
	const from = day.getTime();
	const to = addDays(day, 1).getTime();
	const start = new Date(e.startAt).getTime();
	let end = e.endAt ? new Date(e.endAt).getTime() : start;
	if (e.allDay) {
		end = start + DAY_MS - 1;
	}
	return start < to && (end > from || start >= from);
}

/**
 * Whether the list of a week that starts on `from` names an event under `day`:
 * once, on the first of its days in that week. An event that runs for a month
 * is not on every day again.
 */
export const listedOn = (e: EventItem, day: Date, from: Date): boolean =>
	onDay(e, day) &&
	(day.getTime() <= from.getTime() ||
		new Date(e.startAt).getTime() >= day.getTime());

export const QUARTERS = [
	{ id: "Q1", label: "Q1", months: "Jan – Mar", start: 0 },
	{ id: "Q2", label: "Q2", months: "Apr – Jun", start: 3 },
	{ id: "Q3", label: "Q3", months: "Jul – Sep", start: 6 },
	{ id: "Q4", label: "Q4", months: "Oct – Dec", start: 9 },
] as const;
export type QuarterId = (typeof QUARTERS)[number]["id"];

/**
 * The running or next quarter of that name: a quarter that is over this year
 * is next year's, so in December "Q1" is the coming January to March.
 */
export function quarterRange(id: QuarterId, now = new Date()) {
	const q = QUARTERS.find((x) => x.id === id) ?? QUARTERS[0];
	const over = now >= new Date(now.getFullYear(), q.start + 3, 1);
	const year = now.getFullYear() + (over ? 1 : 0);
	return {
		from: new Date(year, q.start, 1),
		to: new Date(year, q.start + 3, 1, 0, 0, -1),
	};
}

/** Convert an ISO string to a `datetime-local` input value (local time). */
export function toLocalInput(iso: string | Date): string {
	const d = new Date(iso);
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const toDateInput = (iso: string | Date) =>
	toLocalInput(iso).slice(0, 10);

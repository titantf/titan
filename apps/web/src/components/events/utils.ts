import { timeAgo } from "@/lib/format";
import { safeDateFormat } from "@/lib/utc";

import type { EventItem, RsvpResponse } from "./types";

const DAY_MS = 86_400_000;

const dateFmt = safeDateFormat(
	new Intl.DateTimeFormat("en-GB", {
		day: "numeric",
		month: "short",
		year: "numeric",
	})
);
const timeFmt = safeDateFormat(
	new Intl.DateTimeFormat("en-US", {
		hour: "numeric",
		minute: "2-digit",
	})
);
const dateTimeFmt = safeDateFormat(
	new Intl.DateTimeFormat("en-GB", {
		day: "2-digit",
		hour: "numeric",
		hour12: true,
		minute: "2-digit",
		month: "short",
		year: "2-digit",
	})
);

export const formatDate = (d: Date | string) => dateFmt.format(new Date(d));
export const formatTime = (d: Date | string) => timeFmt.format(new Date(d));
export const formatDateTime = (d: Date | string) =>
	dateTimeFmt.format(new Date(d));

const isMidnight = (d: Date) =>
	d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0;
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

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
		return `${formatDate(start)} → ${formatDate(end)}`;
	}
	return `${formatDateTime(start)} → ${formatDateTime(end)}`;
}

/** "Starts in 2 hours" / "Ends in 10 minutes" / "Ended 3 days ago". */
export function countdown(
	e: { allDay: boolean; endAt: string | null; startAt: string },
	now = Date.now()
): string {
	const start = new Date(e.startAt).getTime();
	let end = e.endAt ? new Date(e.endAt).getTime() : start;
	if (e.allDay) {
		end = start + DAY_MS - 60_000; // legacy: 23:59 of the day
	}
	if (now < start) {
		return `Starts ${timeAgo(start)}`;
	}
	if (now <= end) {
		return `Ends ${timeAgo(end)}`;
	}
	return `Ended ${timeAgo(end)}`;
}

export const RSVP_LABELS: Record<RsvpResponse, string> = {
	maybe: "Interested",
	no: "Can't go",
	yes: "Going",
};

export const steamConnectUrl = (ip: string) => `steam://connect/${ip}`;

/** Deterministic monochrome placeholder when an event has no banner. */
export function bannerStyle(e: Pick<EventItem, "banner" | "id">) {
	if (e.banner) {
		return;
	}
	let hash = 0;
	for (const ch of e.id) {
		hash = (hash * 31 + ch.charCodeAt(0)) % 360;
	}
	return {
		backgroundImage: `linear-gradient(135deg, oklch(0.32 0 0) 0%, oklch(0.18 0 0) ${40 + (hash % 40)}%, oklch(0.1 0 0) 100%)`,
	};
}

/** Start of the local day. */
export const startOfDay = (d: Date) =>
	new Date(d.getFullYear(), d.getMonth(), d.getDate());

export const addDays = (d: Date, n: number) =>
	new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** Event overlaps the local day [day, day+1). All-day events cover their day. */
export function onDay(e: EventItem, day: Date): boolean {
	const from = day.getTime();
	const to = addDays(day, 1).getTime();
	const start = new Date(e.startAt).getTime();
	let end = e.endAt ? new Date(e.endAt).getTime() : start;
	if (e.allDay) {
		end = start + DAY_MS - 1;
	}
	return start < to && end >= from;
}

export const QUARTERS = [
	{ id: "Q1", label: "Q1", months: "Jan – Mar", start: 0 },
	{ id: "Q2", label: "Q2", months: "Apr – Jun", start: 3 },
	{ id: "Q3", label: "Q3", months: "Jul – Sep", start: 6 },
	{ id: "Q4", label: "Q4", months: "Oct – Dec", start: 9 },
] as const;
export type QuarterId = (typeof QUARTERS)[number]["id"];

export function quarterRange(id: QuarterId, year = new Date().getFullYear()) {
	const q = QUARTERS.find((x) => x.id === id) ?? QUARTERS[0];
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

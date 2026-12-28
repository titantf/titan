// Every date and time the launcher shows (#960). Times stay UTC instants (ISO
// text, epoch ms, a Date) everywhere else; only these helpers turn them into
// words, in the player's zone: the titan.tf account's timezone when it is a
// valid one, else the zone Windows or macOS reports (signed out, unset, or a
// zone this webview doesn't know). Pure but for `useTimeZone`, so the tests
// can pass any zone.
import { useAccount } from "./queries";

/** An instant: ISO text, epoch milliseconds or a Date. */
export type Instant = Date | number | string;

const MINUTE = 60_000;

/** Epoch ms of `at`, NaN when it is no time. */
export function instantMs(at: Instant): number {
	if (at instanceof Date) {
		return at.getTime();
	}
	return typeof at === "number" ? at : Date.parse(at);
}

// One Intl formatter per locale, zone and options: building one is slow, and
// a chat thread formats every message.
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(
	locale: string,
	zone: string,
	options: Intl.DateTimeFormatOptions
): Intl.DateTimeFormat {
	const key = `${locale}|${zone}|${JSON.stringify(options)}`;
	let format = formatters.get(key);
	if (!format) {
		format = new Intl.DateTimeFormat(locale, { ...options, timeZone: zone });
		formatters.set(key, format);
	}
	return format;
}

/** The zone this computer reports ("Asia/Singapore"), else UTC. */
export function systemZone(): string {
	try {
		return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
	} catch {
		return "UTC";
	}
}

const knownZones = new Map<string, boolean>();

/** Whether this webview knows `zone`: an IANA name such as "Asia/Singapore". */
export function isZone(zone: string): boolean {
	let known = knownZones.get(zone);
	if (known === undefined) {
		try {
			known = Boolean(formatter("en-US", zone, {}));
		} catch {
			known = false;
		}
		knownZones.set(zone, known);
	}
	return known;
}

/** The account's zone when it is one, else this computer's. */
export function pickZone(chosen: string | null | undefined): string {
	const zone = chosen?.trim() ?? "";
	return zone && isZone(zone) ? zone : systemZone();
}

/**
 * The player's zone, for the formatters below. Follows the account
 * (`timezone` on `get_account`); signed out, while it loads, or with no zone
 * set it is this computer's.
 */
export function useTimeZone(): string {
	return pickZone(useAccount().data?.timezone);
}

const PARTS: Intl.DateTimeFormatOptions = {
	day: "numeric",
	hour: "numeric",
	hourCycle: "h23",
	minute: "numeric",
	month: "numeric",
	second: "numeric",
	year: "numeric",
};

/** Minutes `zone` is ahead of UTC at `ms`: 480 in Singapore, -300 in New York. */
export function zoneOffset(ms: number, zone: string): number {
	const parts = formatter("en-US", zone, PARTS).formatToParts(ms);
	const part = (type: Intl.DateTimeFormatPartTypes) =>
		Number(parts.find((p) => p.type === type)?.value ?? 0);
	const wall = Date.UTC(
		part("year"),
		part("month") - 1,
		part("day"),
		part("hour") % 24,
		part("minute"),
		part("second")
	);
	return Math.round((wall - Math.floor(ms / 1000) * 1000) / MINUTE);
}

/** "UTC+8", "UTC-3:30", or "UTC" for an offset in minutes. */
export function offsetLabel(minutes: number): string {
	if (minutes === 0) {
		return "UTC";
	}
	const sign = minutes > 0 ? "+" : "-";
	const hours = Math.floor(Math.abs(minutes) / 60);
	const rest = Math.abs(minutes) % 60;
	const tail = rest > 0 ? `:${String(rest).padStart(2, "0")}` : "";
	return `UTC${sign}${hours}${tail}`;
}

// English locales that name their own zones the short way players know them
// ("SGT", "AEST", "IST", "BST"); en-US alone has names for American zones only
// and gives "GMT+8" for the rest.
const NAMING = [
	"en-US",
	"en-GB",
	"en-SG",
	"en-AU",
	"en-NZ",
	"en-IN",
	"en-IE",
	"en-CA",
	"en-ZA",
] as const;
const SHORT_NAME: Intl.DateTimeFormatOptions = { timeZoneName: "short" };
const ABBREVIATION = /^[A-Z]{2,5}$/u;
const LABEL_STEP = 15 * MINUTE;
const LABELS_KEPT = 500;
const labels = new Map<string, string>();

/**
 * The zone's short name at `at`, for a clock time shown alone: "SGT", "EST"
 * or "EDT", else the offset ("UTC+8"). Zones change only on a quarter hour, so
 * one answer per zone and quarter hour is kept.
 */
export function zoneLabel(at: Instant, zone: string): string {
	const ms = instantMs(at);
	if (!Number.isFinite(ms)) {
		return "";
	}
	const key = `${zone}|${Math.floor(ms / LABEL_STEP)}`;
	const kept = labels.get(key);
	if (kept !== undefined) {
		return kept;
	}
	let label: string | null = null;
	for (const locale of NAMING) {
		const name = formatter(locale, zone, SHORT_NAME)
			.formatToParts(ms)
			.find((p) => p.type === "timeZoneName")?.value;
		if (name && ABBREVIATION.test(name)) {
			label = name;
			break;
		}
	}
	label ??= offsetLabel(zoneOffset(ms, zone));
	if (labels.size >= LABELS_KEPT) {
		labels.clear();
	}
	labels.set(key, label);
	return label;
}

const DAY: Intl.DateTimeFormatOptions = {
	day: "numeric",
	month: "short",
	year: "numeric",
};
const DATE_TIME: Intl.DateTimeFormatOptions = {
	day: "numeric",
	hour: "numeric",
	minute: "2-digit",
	month: "short",
	year: "numeric",
};
const CLOCK: Intl.DateTimeFormatOptions = {
	hour: "2-digit",
	hourCycle: "h23",
	minute: "2-digit",
};

/** "3 Dec 2026" on the player's calendar; "" when `at` is no time. */
export function formatDate(at: Instant, zone: string): string {
	const ms = instantMs(at);
	return Number.isFinite(ms) ? formatter("en-GB", zone, DAY).format(ms) : "";
}

/** "Dec 3, 2026, 4:05 PM SGT", as the site's full dates read, with the zone. */
export function formatDateTime(at: Instant, zone: string): string {
	const ms = instantMs(at);
	if (!Number.isFinite(ms)) {
		return "";
	}
	const text = formatter("en-US", zone, DATE_TIME).format(ms);
	return `${text} ${zoneLabel(ms, zone)}`;
}

/** "08:00 SGT": a clock time, as in "resets 08:00 SGT". */
export function formatClock(at: Instant, zone: string): string {
	const ms = instantMs(at);
	if (!Number.isFinite(ms)) {
		return "";
	}
	const text = formatter("en-GB", zone, CLOCK).format(ms);
	return `${text} ${zoneLabel(ms, zone)}`;
}

// Spans, not calendar days: 35 hours is "in 1 day". "Tomorrow" could be wrong.
const rtf = new Intl.RelativeTimeFormat("en");
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
	["year", 31_536_000],
	["month", 2_592_000],
	["week", 604_800],
	["day", 86_400],
	["hour", 3600],
	["minute", 60],
	["second", 1],
];

/** "3 minutes ago", "in 2 hours", as the website's RelativeTime prints it. */
export function relativeTime(at: Instant, now: number = Date.now()): string {
	const ms = instantMs(at);
	if (!Number.isFinite(ms)) {
		return "";
	}
	const seconds = (ms - now) / 1000;
	for (const [unit, size] of UNITS) {
		if (Math.abs(seconds) >= size || unit === "second") {
			const count = Math.round(seconds / size);
			return count ? rtf.format(count, unit) : "now";
		}
	}
	return "";
}

const AGO_STEPS: [number, string][] = [
	[60, "m"],
	[3600, "h"],
	[86_400, "d"],
	[2_592_000, "mo"],
	[31_536_000, "y"],
];

/**
 * "just now", "5m ago", "3d ago" for lists. A number here is Unix seconds
 * (install and file times from Rust), text is ISO.
 */
export function timeAgo(
	input: number | string,
	now: number = Date.now()
): string {
	const ms = typeof input === "number" ? input * 1000 : Date.parse(input);
	const seconds = Math.max(0, Math.round((now - ms) / 1000) || 0);
	if (seconds < 60) {
		return "just now";
	}
	let label = "m";
	let size = 60;
	for (const [s, l] of AGO_STEPS) {
		if (seconds >= s) {
			size = s;
			label = l;
		}
	}
	return `${Math.floor(seconds / size)}${label} ago`;
}

/**
 * Time left in plain words: "3 d 14 h", "14 h 39 min", "5 min". Null once it
 * has passed or is unknown, so the line leaves it out (never "soon").
 */
export function timeLeft(
	iso: string | null,
	now: number = Date.now()
): string | null {
	if (!iso) {
		return null;
	}
	const ms = Date.parse(iso) - now;
	if (!Number.isFinite(ms) || ms <= 0) {
		return null;
	}
	const minutes = Math.ceil(ms / MINUTE);
	const days = Math.floor(minutes / 1440);
	const hours = Math.floor((minutes % 1440) / 60);
	const mins = minutes % 60;
	if (days > 0) {
		return hours > 0 ? `${days} d ${hours} h` : `${days} d`;
	}
	if (hours > 0) {
		return mins > 0 ? `${hours} h ${mins} min` : `${hours} h`;
	}
	return `${mins} min`;
}

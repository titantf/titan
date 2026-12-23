// The viewer's time zone (#960). Times stay UTC instants everywhere (ISO text,
// epoch ms, a Date); only display turns them into words, in this zone: the
// one picked by hand in Settings, else ("Auto", and signed out) the zone the
// browser reports. The site shell sets it from `/api/core/viewer`
// (components/viewer-zone-sync.tsx) and keeps the last one in this
// browser, so the next page shows the right zone before the viewer loads.
// The server render keeps its own clock; times rendered there are UTC days
// (see `formatDayUtc`) or show only after mount.
// Not from ./utc: utc.ts builds its viewer formatter with `zonedFormat`.
type DateInput = string | number | Date | null | undefined;

const dateOf = (value: DateInput): Date | null => {
	if (value === null || value === undefined || value === "") {
		return null;
	}
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? null : date;
};

const SAVED_KEY = "titan:timezone";
const MINUTE = 60_000;

const knownZones = new Map<string, boolean>();

/** Whether `zone` is an IANA zone this runtime knows ("Asia/Singapore"). */
export function isTimeZone(zone: unknown): zone is string {
	if (typeof zone !== "string" || zone.trim() === "") {
		return false;
	}
	let known = knownZones.get(zone);
	if (known === undefined) {
		try {
			known = Boolean(new Intl.DateTimeFormat("en-US", { timeZone: zone }));
		} catch {
			known = false;
		}
		knownZones.set(zone, known);
	}
	return known;
}

/** The zone this browser (or the server process) runs in, else UTC. */
export function deviceZone(): string {
	try {
		return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
	} catch {
		return "UTC";
	}
}

const isBrowser = typeof window !== "undefined";

function savedZone(): string | null {
	if (!isBrowser) {
		return null;
	}
	try {
		const saved = window.localStorage.getItem(SAVED_KEY);
		return isTimeZone(saved) ? saved : null;
	} catch {
		return null;
	}
}

/** The zone picked by hand, or null (Auto) to follow the device. Browser only. */
let chosen: string | null = savedZone();
const listeners = new Set<() => void>();

/**
 * The zone an account picked by hand, or null while it is on Auto (#1476):
 * `timezone` then only holds the last zone a browser of theirs reported.
 */
export const pickedZone = (
	account:
		| { timezone?: string | null; timezoneAuto?: boolean }
		| null
		| undefined
): string | null =>
	account?.timezoneAuto === false ? (account.timezone ?? null) : null;

/**
 * Sets the account's zone (null or an unknown zone: follow the device). Only
 * the browser keeps it; on the server, where one process renders every
 * viewer's page, this does nothing.
 */
export function setViewerZone(zone: string | null | undefined): void {
	if (!isBrowser) {
		return;
	}
	const next = isTimeZone(zone) ? zone : null;
	if (next === chosen) {
		return;
	}
	chosen = next;
	try {
		if (next) {
			window.localStorage.setItem(SAVED_KEY, next);
		} else {
			window.localStorage.removeItem(SAVED_KEY);
		}
	} catch {
		// Private mode: the zone still holds for this page.
	}
	for (const listener of listeners) {
		listener();
	}
}

let lastDevice = deviceZone();

/**
 * Reads the device's zone again (a laptop that travelled): on Auto, whoever
 * listens to the viewer's zone draws again when it changed.
 */
export function checkDeviceZone(): string {
	const device = deviceZone();
	if (device !== lastDevice) {
		lastDevice = device;
		if (!chosen) {
			for (const listener of listeners) {
				listener();
			}
		}
	}
	return device;
}

/** The zone every time on the site shows in ("Asia/Singapore"). */
export const viewerZone = (): string => chosen ?? deviceZone();

/** Calls `listener` when the account's zone changes (hooks/use-viewer-zone.ts). */
export const subscribeViewerZone = (listener: () => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};

/** Formats with the options given, in `viewerZone()` at the time of the call. */
export interface ZonedFormat {
	format: (value: Date | number) => string;
	formatToParts: (value: Date | number) => Intl.DateTimeFormatPart[];
}

/**
 * `new Intl.DateTimeFormat(locale, options)` in the viewer's zone, for the
 * module-level formatters of the site: one Intl formatter per zone is built
 * on first use and kept. Options that name their own `timeZone` (UTC days,
 * staff clocks) keep it.
 */
export function zonedFormat(
	locale: string | undefined,
	options: Intl.DateTimeFormatOptions
): ZonedFormat {
	const byZone = new Map<string, Intl.DateTimeFormat>();
	const current = (): Intl.DateTimeFormat => {
		// The server keeps its process zone: nothing chosen there.
		const zone = options.timeZone ?? (isBrowser ? viewerZone() : "");
		let format = byZone.get(zone);
		if (!format) {
			format = new Intl.DateTimeFormat(
				locale,
				zone ? { ...options, timeZone: zone } : options
			);
			byZone.set(zone, format);
		}
		return format;
	};
	return {
		format: (value) => current().format(value),
		formatToParts: (value) => current().formatToParts(value),
	};
}

const OFFSET_PARTS: Intl.DateTimeFormatOptions = {
	day: "numeric",
	hour: "numeric",
	hourCycle: "h23",
	minute: "numeric",
	month: "numeric",
	second: "numeric",
	year: "numeric",
};
const offsetFormats = new Map<string, Intl.DateTimeFormat>();

/** Minutes `zone` is ahead of UTC at `ms`: 480 in Singapore, -300 in New York. */
export function zoneOffset(ms: number, zone: string): number {
	let format = offsetFormats.get(zone);
	if (!format) {
		format = new Intl.DateTimeFormat("en-US", {
			...OFFSET_PARTS,
			timeZone: zone,
		});
		offsetFormats.set(zone, format);
	}
	const parts = format.formatToParts(ms);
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

/** The instant (epoch ms) when clocks in `zone` show `wall`, a wall time written as UTC ms. */
export function wallToInstant(wall: number, zone: string): number {
	// The offset at the wall time is a first guess; the second look is right
	// around a change to or from summer time.
	const guess = wall - zoneOffset(wall, zone) * MINUTE;
	return wall - zoneOffset(guess, zone) * MINUTE;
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
// ("SGT", "AEST", "IST", "BST"); en-US alone names American zones only and
// gives "GMT+8" for the rest. The launcher labels zones the same way.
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
const ABBREVIATION = /^[A-Z]{2,5}$/u;
const nameFormats = new Map<string, Intl.DateTimeFormat>();
const LABEL_STEP = 15 * MINUTE;
const LABELS_KEPT = 500;
const labels = new Map<string, string>();

function shortName(locale: string, zone: string, ms: number): string | null {
	const key = `${locale}|${zone}`;
	let format = nameFormats.get(key);
	if (!format) {
		format = new Intl.DateTimeFormat(locale, {
			timeZone: zone,
			timeZoneName: "short",
		});
		nameFormats.set(key, format);
	}
	const name = format
		.formatToParts(ms)
		.find((p) => p.type === "timeZoneName")?.value;
	return name && ABBREVIATION.test(name) ? name : null;
}

/**
 * The zone's short name at `at`, for a clock time: "SGT", "EST" or "EDT",
 * else the offset ("UTC+8"). Defaults to the viewer's zone. Empty for no date.
 */
export function zoneLabel(at: DateInput, zone: string = viewerZone()): string {
	const date = dateOf(at);
	if (!(date && isTimeZone(zone))) {
		return "";
	}
	const ms = date.getTime();
	const key = `${zone}|${Math.floor(ms / LABEL_STEP)}`;
	const kept = labels.get(key);
	if (kept !== undefined) {
		return kept;
	}
	let label: string | null = null;
	for (const locale of NAMING) {
		label = shortName(locale, zone, ms);
		if (label) {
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

/** "America/New_York" → "America/New York", the name beside a date field. */
export const zonePlace = (zone: string = viewerZone()): string =>
	zone.replace(/_/g, " ");

/** "Asia/Singapore" → "Asia/Singapore (SGT)", for pickers and notes. */
export const zoneName = (zone: string, at: DateInput = Date.now()): string => {
	const label = zoneLabel(at, zone);
	const place = zonePlace(zone);
	return label && label !== place ? `${place} (${label})` : place;
};

/**
 * "Asia/Singapore (UTC+8)": the cheap label for a list of every zone (one
 * Intl formatter per zone, not one per naming locale).
 */
export const zoneOffsetName = (
	zone: string,
	at: number = Date.now()
): string => {
	const place = zone.replace(/_/g, " ");
	try {
		return `${place} (${offsetLabel(zoneOffset(at, zone))})`;
	} catch {
		return place;
	}
};

/**
 * UTC date helpers. Titan runs on one clock: every schedule, reset and staff
 * record is in UTC. The staff console prints times in UTC with the label, so
 * two staff members in different countries read the same line; the viewer's
 * own time goes in the tooltip.
 */

export type DateInput = string | number | Date | null | undefined;

const UTC_DATE = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
	year: "numeric",
});
const UTC_TIME = new Intl.DateTimeFormat("en-GB", {
	hour: "2-digit",
	hourCycle: "h23",
	minute: "2-digit",
	timeZone: "UTC",
});
const UTC_WEEKDAY = new Intl.DateTimeFormat("en-GB", {
	timeZone: "UTC",
	weekday: "short",
});
const LOCAL = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	hour: "2-digit",
	hourCycle: "h23",
	minute: "2-digit",
	month: "short",
	timeZoneName: "short",
	year: "numeric",
});

/**
 * A real date, or null for an empty or invalid value. The one check every
 * date formatter of the web app goes through: rows of the legacy import may
 * lack a date, and `Intl.DateTimeFormat.format` throws RangeError on an
 * invalid one.
 */
export const validDate = (value: DateInput): Date | null => {
	if (value === null || value === undefined || value === "") {
		return null;
	}
	const date = new Date(value);
	const time = date.getTime();
	// 0 is a field that was never set, not 1 Jan 1970.
	return Number.isNaN(time) || time <= 0 ? null : date;
};

/** What a date field shows when the row has no usable date. */
export const UNKNOWN_DATE = "Unknown";

/**
 * `fmt` made safe: `format` takes any stored value and prints `fallback`
 * ("Unknown") for an empty or invalid one instead of throwing.
 */
export function safeDateFormat(
	fmt: Intl.DateTimeFormat,
	fallback = UNKNOWN_DATE
): { format: (value: DateInput) => string } {
	return {
		format: (value) => {
			const date = validDate(value);
			return date ? fmt.format(date) : fallback;
		},
	};
}

/** "1 Dec 2026" in UTC. Empty or invalid → "". */
export function formatUtcDate(value: DateInput): string {
	const date = validDate(value);
	return date ? UTC_DATE.format(date) : "";
}

/** "1 Dec 2026, 03:41 UTC". Empty or invalid → "". */
export function formatUtcDateTime(value: DateInput): string {
	const date = validDate(value);
	return date ? `${UTC_DATE.format(date)}, ${UTC_TIME.format(date)} UTC` : "";
}

/** "Tue 1 Dec 2026, 03:41 UTC", for schedule previews. */
export function formatUtcLong(value: DateInput): string {
	const date = validDate(value);
	return date ? `${UTC_WEEKDAY.format(date)} ${formatUtcDateTime(date)}` : "";
}

/** The same instant on the viewer's clock, for tooltips: "1 Dec 2026, 11:41 GMT+8". */
export function formatViewerDateTime(value: DateInput): string {
	const date = validDate(value);
	return date ? LOCAL.format(date) : "";
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Value for `<input type="datetime-local">` showing the instant in UTC: "2026-12-01T03:41". */
export function toUtcInputValue(value: DateInput): string {
	const date = validDate(value);
	if (!date) {
		return "";
	}
	return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

const INPUT_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

/** Reads a `datetime-local` value as UTC and returns the ISO instant, or null. */
export function fromUtcInputValue(value: string): string | null {
	const m = INPUT_RE.exec(value.trim());
	if (!m) {
		return null;
	}
	const [, y, mo, d, h, mi, s] = m;
	const ms = Date.UTC(
		Number(y),
		Number(mo) - 1,
		Number(d),
		Number(h),
		Number(mi),
		Number(s ?? 0)
	);
	const date = new Date(ms);
	// Date.UTC rolls 31 Feb over to March; refuse such input instead.
	if (
		date.getUTCDate() !== Number(d) ||
		date.getUTCMonth() !== Number(mo) - 1
	) {
		return null;
	}
	return date.toISOString();
}

/** Start of the UTC day of `value` (00:00:00.000 UTC). */
export function startOfUtcDay(value: Date | number | string): Date {
	const date = new Date(value);
	return new Date(
		Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
	);
}

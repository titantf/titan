import {
	compactCents,
	compactNumber,
	fullCents,
	fullNumber,
} from "@hype/contracts/number-format";

import { type DateInput, safeDateFormat, validDate } from "./utc";
import { zonedFormat, zoneLabel } from "./zone";

/**
 * Credits are integer cents. Below $10K the full amount with cents ("$435.65"),
 * from $10K up short ("$12.3K"): see `@hype/contracts/number-format`. Pass
 * `{ unit: true }` ("$12.34 credits") where credits share a view with real
 * money amounts, so the two can't be mistaken for each other.
 */
export const formatCredits = (
	cents: number,
	{ unit = false }: { unit?: boolean } = {}
): string => `${compactCents(cents)}${unit ? " credits" : ""}`;

/** The exact credits amount ("$97,641.20"), for tooltips and receipts. */
export const formatCreditsFull = (
	cents: number,
	{ unit = false }: { unit?: boolean } = {}
): string => `${fullCents(cents)}${unit ? " credits" : ""}`;

/** Counts, XP, scores: "9,999", then "12.3K", "4.5M" from 10,000 up. */
export const formatNumber = (value: number): string => compactNumber(value);

/** The exact count ("234,645,000"), for tooltips and accessible labels. */
export const formatNumberFull = (value: number): string => fullNumber(value);

/**
 * Real money in major units of an ISO currency → "$12.34" (USD), "SGD 12.34".
 * Unknown codes (staff-configured strings) fall back to "12.34 XYZ".
 */
export function formatMoney(
	amount: number,
	currency: string,
	{ decimals = 2 }: { decimals?: number } = {}
): string {
	const code = currency.trim().toUpperCase();
	try {
		return new Intl.NumberFormat("en-US", {
			currency: code,
			maximumFractionDigits: decimals,
			minimumFractionDigits: decimals,
			style: "currency",
		}).format(amount);
	} catch {
		return `${amount.toLocaleString("en-US", {
			maximumFractionDigits: decimals,
			minimumFractionDigits: decimals,
		})} ${code}`;
	}
}
/** Same rule as `formatNumber` (kept for older call sites). */
export const formatCompact = (value: number): string => compactNumber(value);

const KIB = 1024;
const MIB = 1024 * KIB;
const GIB = 1024 * MIB;
const oneDecimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

/** File and memory sizes: "1.5 GiB", "512 MiB", "8.4 MiB", "640 KiB". */
export function formatBytes(bytes: number): string {
	if (bytes >= GIB) {
		return `${(bytes / GIB).toFixed(1)} GiB`;
	}
	if (bytes >= 10 * MIB) {
		return `${Math.round(bytes / MIB)} MiB`;
	}
	if (bytes >= MIB) {
		return `${oneDecimal.format(bytes / MIB)} MiB`;
	}
	return `${Math.max(1, Math.round(bytes / KIB))} KiB`;
}

// Spans, not calendar days: 35 hours is "in 1 day". "Tomorrow" could be wrong.
const rtf = new Intl.RelativeTimeFormat("en");
const shortRtf = new Intl.RelativeTimeFormat("en", { style: "narrow" });
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
	["year", 31_536_000],
	["month", 2_592_000],
	["week", 604_800],
	["day", 86_400],
	["hour", 3600],
	["minute", 60],
	["second", 1],
];

/** Newer than this is "just now". */
const JUST_NOW_SECONDS = 10;

/**
 * "3 minutes ago", or "in 3 minutes" for a time to come. `past` is for things
 * that did happen: this device's clock can run behind the server's, and a
 * message just sent is "just now", never "in 1 second" (#249). `short` is
 * "3m ago", for a line where a name needs the room (#6004).
 */
export function timeAgo(
	date: DateInput,
	{ past = false, short = false }: { past?: boolean; short?: boolean } = {}
): string {
	const at = validDate(date);
	if (!at) {
		return "";
	}
	const seconds = (at.getTime() - Date.now()) / 1000;
	if (past && seconds > -JUST_NOW_SECONDS) {
		return "just now";
	}
	const span = Math.abs(seconds);
	for (const [index, [unit, size]] of UNITS.entries()) {
		// 59.7 seconds rounds to 60 of them: that is "1 minute ago".
		const smaller = UNITS[index + 1]?.[1] ?? size;
		const rounded = Math.round(span / smaller) * smaller;
		if (span >= size || rounded >= size || unit === "second") {
			// Years that are over: 6 years and 8 months is "6 years ago".
			const whole = unit === "year" && seconds < 0 ? Math.ceil : Math.round;
			const count = whole(seconds / size);
			return count ? (short ? shortRtf : rtf).format(count, unit) : "now";
		}
	}
	return "";
}

/**
 * Whole-number percentages of `counts` that sum to exactly 100 (largest
 * remainder), so 5/5/4 votes show 36/36/28 %, not 36/36/29 = 101 %.
 * All zeros → all 0.
 */
export function percentShares(counts: readonly number[]): number[] {
	const total = counts.reduce((sum, n) => sum + n, 0);
	if (total <= 0) {
		return counts.map(() => 0);
	}
	const exact = counts.map((n) => (n / total) * 100);
	const shares = exact.map(Math.floor);
	let left = 100 - shares.reduce((sum, n) => sum + n, 0);
	const order = exact
		.map((value, index) => ({ index, rest: value - Math.floor(value) }))
		.sort((a, b) => b.rest - a.rest || a.index - b.index);
	for (const { index } of order) {
		if (left <= 0) {
			break;
		}
		shares[index] = (shares[index] ?? 0) + 1;
		left -= 1;
	}
	return shares;
}

const DATE = safeDateFormat(
	zonedFormat("en-US", {
		day: "numeric",
		month: "short",
		year: "numeric",
	})
);
const DATE_TIME = safeDateFormat(
	zonedFormat("en-US", {
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
		month: "short",
		year: "numeric",
	})
);
const DATE_UTC = safeDateFormat(
	new Intl.DateTimeFormat("en-US", {
		day: "numeric",
		month: "short",
		timeZone: "UTC",
		year: "numeric",
	}),
	""
);

/**
 * "Mar 4, 2026" in the viewer's time zone (their account's, else the
 * browser's: lib/zone.ts) — one locale for every page (never a bare
 * `toLocaleDateString()`, which follows the browser). Empty → "—".
 */
export const formatDate = (value: DateInput): string =>
	value ? DATE.format(value) : "—";

/** "Mar 4, 2026, 3:07 PM" (see `formatDate`). Empty → "—". */
export const formatDateTime = (value: DateInput): string =>
	value ? DATE_TIME.format(value) : "—";

const CLOCK = zonedFormat("en-US", { hour: "numeric", minute: "2-digit" });

/**
 * A clock time with the zone, for resets and starts shown without a date:
 * "8:00 AM SGT", "3:00 PM UTC+5:30". Empty or invalid → "".
 */
export function formatClockTime(value: DateInput): string {
	const date = validDate(value);
	return date ? `${CLOCK.format(date)} ${zoneLabel(date)}` : "";
}

/** "Mar 4, 2026, 3:07 PM SGT": `formatDateTime` with the zone. Empty → "—". */
export function formatDateTimeZoned(value: DateInput): string {
	const date = validDate(value);
	return date ? `${DATE_TIME.format(date)} ${zoneLabel(date)}` : "—";
}

/**
 * "Mar 4, 2026" on Titan's clock (UTC), for dates the server renders: the
 * server and every browser print the same day, so hydration matches (a
 * viewer's own zone would turn Jun 29 into Jun 30 in the browser and throw
 * React #418). No date → "".
 */
export const formatDayUtc = (value: DateInput): string =>
	DATE_UTC.format(value);

const plural = new Intl.PluralRules("en-US");

/** Shared plural label: (1, "item") → "1 item", (1200, "item") → "1,200 items", (12_400, "item") → "12.4K items". */
export function countLabel(n: number, one: string, other = `${one}s`): string {
	return `${compactNumber(n)} ${plural.select(n) === "one" ? one : other}`;
}

/** `countLabel` with the exact count: (12_400, "gem") → "12,400 gems". */
export function countLabelFull(
	n: number,
	one: string,
	other = `${one}s`
): string {
	return `${fullNumber(n)} ${plural.select(n) === "one" ? one : other}`;
}

/** Countdown clock "m:ss" of a duration in ms, never below "0:00" (75_400 is "1:15"). */
export function formatClock(ms: number): string {
	const total = Math.max(0, Math.floor(ms / 1000));
	return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

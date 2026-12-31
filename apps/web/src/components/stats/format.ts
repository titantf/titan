// Display helpers for the stats pages.

import { compactNumber } from "@hype/contracts/number-format";

import { formatNumberFull } from "@/lib/format";
import { safeDateFormat } from "@/lib/utc";
import { zonedFormat } from "@/lib/zone";

const dec2 = new Intl.NumberFormat("en-US", {
	maximumFractionDigits: 2,
	minimumFractionDigits: 2,
});
const dec1 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

/** number_format($n, 0), short from 10,000 ("12.3K"); "—" for unavailable metrics. */
export const fmt = (value: number | null | undefined): string =>
	value === null || value === undefined
		? "—"
		: compactNumber(Math.round(value));

export const fmt2 = (value: number | null | undefined): string =>
	value === null || value === undefined ? "—" : dec2.format(value);

export const fmt1 = (value: number | null | undefined): string =>
	value === null || value === undefined ? "—" : dec1.format(value);

/** Seconds as hours with one decimal: "12.5", "1,204.3". */
export const formatHours = (seconds: number): string =>
	dec1.format(Math.max(0, seconds) / 3600);

/**
 * Time a couple played together: "12 h", or "45 min" under an hour, "None"
 * under a minute. Here and not in the board: the profile reads it too, and must
 * not load the board's search and sort controls (#1835).
 */
export function togetherLabel(seconds: number | undefined): string {
	const s = Math.max(0, Math.floor(seconds ?? 0));
	if (s < 60) {
		return "None";
	}
	return s < 3600
		? `${Math.floor(s / 60)} min`
		: `${formatNumberFull(Math.floor(s / 3600))} h`;
}

const pad = (n: number, width: number) => String(n).padStart(width, "0");

/**
 * Legacy SecondsToTime($seconds, $decimal): [HH:]MM:SS(.fff) — hours only
 * when >= 1 h; `decimals` 0-3. Rounded before it is split, so 599.9 s is
 * "10:00" and never "09:60".
 */
export function formatRaceTime(totalSeconds: number, decimals = 3): string {
	const negative = totalSeconds < 0;
	const abs = Number(Math.abs(totalSeconds).toFixed(decimals));
	const hours = Math.floor(abs / 3600);
	const minutes = Math.floor((abs - hours * 3600) / 60);
	const seconds = abs - hours * 3600 - minutes * 60;
	const secs = seconds
		.toFixed(decimals)
		.padStart(decimals ? 3 + decimals : 2, "0");
	const body = `${hours >= 1 ? `${pad(hours, 2)}:` : ""}${pad(minutes, 2)}:${secs}`;
	return negative ? `-${body}` : body;
}

/** Session lengths: "1.5h" / "12.0m" like the legacy server table. */
export function formatSession(seconds: number): string {
	if (!seconds) {
		return "0m";
	}
	return seconds >= 3600
		? `${dec1.format(seconds / 3600)}h`
		: `${dec1.format(seconds / 60)}m`;
}

const DATE_TIME = { dateStyle: "medium", timeStyle: "short" } as const;
const dateTime = safeDateFormat(zonedFormat("en-GB", DATE_TIME));
const dateTimeUtc = safeDateFormat(
	new Intl.DateTimeFormat("en-GB", { ...DATE_TIME, timeZone: "UTC" })
);

/**
 * "29 Dec 2026, 08:20" on the viewer's clock. Text the server renders too
 * passes `useShownZone()`, or the two print different hours (#5424).
 */
export const formatDateTime = (
	iso: string | number | Date,
	shownZone?: string
): string =>
	(shownZone === "UTC" ? dateTimeUtc : dateTime).format(new Date(iso));

// Display helpers for the stats pages.

import { compactNumber } from "@hype/contracts/number-format";

import { safeDateFormat } from "@/lib/utc";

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

const pad = (n: number, width: number) => String(n).padStart(width, "0");

/**
 * Legacy SecondsToTime($seconds, $decimal): [HH:]MM:SS(.fff) — hours only
 * when >= 1 h; `decimals` 0-3.
 */
export function formatRaceTime(totalSeconds: number, decimals = 3): string {
	const negative = totalSeconds < 0;
	const abs = Math.abs(totalSeconds);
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

/** Flag emoji from an ISO2 code (no image assets needed). */
export function flagEmoji(code: string | null | undefined): string {
	if (code?.length !== 2) {
		return "🏳️";
	}
	const base = 0x1_f1_e6;
	const upper = code.toUpperCase();
	return String.fromCodePoint(
		base + (upper.charCodeAt(0) - 65),
		base + (upper.charCodeAt(1) - 65)
	);
}

const dateTime = safeDateFormat(
	new Intl.DateTimeFormat("en-GB", {
		dateStyle: "medium",
		timeStyle: "short",
	})
);

export const formatDateTime = (iso: string | number | Date): string =>
	dateTime.format(new Date(iso));

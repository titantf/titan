// Player text and numbers as the bot shows them, in messages and on cards.

/**
 * Characters that change how the text around them is drawn without showing
 * themselves: bidirectional controls (a right-to-left override can make a name
 * read as another one) and invisible fillers. The zero width joiner and
 * non-joiner stay: emoji sequences and several scripts need them.
 */
const INVISIBLE_RE =
	/[\u061C\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;
export const NAME_MAX = 32;
const COUNTRY_CODE = /^[a-z]{2}$/i;

/** The first half of an emoji whose second half was cut off. */
const HALF_EMOJI_RE = /[\uD800-\uDBFF]$/;

/** The start of `text`, at most `max` long, and never half an emoji at the end. */
export const cutText = (text: string, max: number): string =>
	text.length > max ? text.slice(0, max).replace(HALF_EMOJI_RE, "") : text;

/** Text cut to `max` characters, with an ellipsis when it was longer. */
export const clip = (text: string, max: number): string =>
	text.length > max ? `${cutText(text, max - 1)}…` : text;

/** Text on one line: no direction overrides or fillers, at most `max` characters. */
export function cleanText(text: string, max: number): string {
	return clip(text.replace(INVISIBLE_RE, "").replace(/\s+/g, " ").trim(), max);
}

const LINE_BREAK_RE = /\r\n|\r|\n/;

/**
 * Text of several lines (an item description) on one line, its lines kept
 * apart by " · " instead of running into each other: "Line one · Line two"
 * (#1257). Blank lines go; the whole is cut at `max` characters.
 */
export function joinedLines(text: string, max: number): string {
	const lines = text
		.split(LINE_BREAK_RE)
		.map((line) => cleanText(line, max))
		.filter(Boolean);
	return cleanText(lines.join(" · "), max);
}

/**
 * In-game colour codes players keep in their Steam name: `<#ef8141>`, `#ef8141`.
 * The same rule as plainPlayerName in packages/contracts, which the bot image
 * does not carry.
 */
const COLOUR_CODE_RE = /<#[0-9a-f]{6}(?:[0-9a-f]{2})?>|#[0-9a-f]{6}/gi;

const withoutCodes = (name: string) => name.replace(COLOUR_CODE_RE, "").trim();

/** A player name without its colour codes, for a card's own layout to cut. */
export const playerName = (name: string) => withoutCodes(name) || "Unnamed";

/** A name on one line, without colour codes, at most NAME_MAX characters. */
export const cleanName = (name: string) =>
	cleanText(withoutCodes(name), NAME_MAX);

// Whole numbers only: country XP is a sum of averages and arrives with decimals.
const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** A whole number with thousands separators; a missing value is 0. */
export const num = (n: number | undefined) => whole.format(n ?? 0);

/** The level as every name shows it: the current one, also after a rebirth (#1916). */
export const levelText = (p: { level?: number }) => num(p.level);

/** A two-letter country code in lower case, or null when it is not one. */
export const countryCode = (code: string | null | undefined) =>
	code && COUNTRY_CODE.test(code) ? code.toLowerCase() : null;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

const count = (n: number, unit: string) =>
	`${n} ${unit}${n === 1 ? "" : "s"} left`;

/** "16 days left", "5 hours left": the time until `end`. */
export function timeLeft(end: string, now: number): string {
	const ms = Date.parse(end) - now;
	if (!(ms > 0)) {
		return "Ended";
	}
	if (ms >= DAY_MS) {
		return count(Math.floor(ms / DAY_MS), "day");
	}
	return ms >= HOUR_MS
		? count(Math.floor(ms / HOUR_MS), "hour")
		: "Less than an hour left";
}

const dollars = new Intl.NumberFormat("en-US", {
	currency: "USD",
	style: "currency",
});

/** Credits from cents, as the website writes them: "$1,234.50". */
export const credits = (cents: number) => dollars.format(cents / 100);

const dateTime = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	hour: "2-digit",
	hourCycle: "h23",
	minute: "2-digit",
	month: "short",
	timeZone: "UTC",
	weekday: "short",
});
const dateOnly = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
	weekday: "short",
});

/**
 * "Sat 20 Dec, 18:00 UTC", or "Sat 20 Dec" for a whole day: for card images,
 * which one picture shows every reader. Message text uses `discordTime`. A
 * whole day starts at midnight where its maker lives, so its noon tells the date.
 */
export const utcTime = (iso: string, wholeDay = false) =>
	wholeDay
		? dateOnly.format(new Date(Date.parse(iso) + 12 * HOUR_MS))
		: `${dateTime.format(new Date(iso))} UTC`;

/**
 * A Discord timestamp (`<t:1766253600:f>`): Discord shows it in each reader's
 * own zone and language (#960). Styles: f "20 December 2026 18:00", R "in 2
 * hours", D "20 December 2026". Empty for no time.
 */
export function discordTime(
	iso: string,
	style: "D" | "f" | "F" | "R" | "t" = "f"
): string {
	const ms = Date.parse(iso);
	return Number.isFinite(ms) ? `<t:${Math.floor(ms / 1000)}:${style}>` : "";
}

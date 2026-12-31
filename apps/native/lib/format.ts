import { dollarsToCents } from "@hype/contracts/money";
import {
	compactCents,
	compactNumber,
	fullCents,
	fullNumber,
} from "@hype/contracts/number-format";

/** Credits are integer cents: "$435.65", then "$12.3K" from $10K up. */
export const formatCredits = (cents: number): string => compactCents(cents);
/** The exact credits amount ("$97,641.20"), for accessibility labels. */
export const formatCreditsFull = (cents: number): string => fullCents(cents);

/** Counts, XP, scores: "9,999", then "12.3K", "4.5M" from 10,000 up. */
export const formatNumber = (value: number): string => compactNumber(value);
/** The exact count ("234,645,000"), for accessibility labels. */
export const formatNumberFull = (value: number): string => fullNumber(value);
export const formatCompact = (value: number): string => compactNumber(value);

const UNITS: [string, number][] = [
	["y", 31_536_000],
	["mo", 2_592_000],
	["w", 604_800],
	["d", 86_400],
	["h", 3600],
	["m", 60],
];

/**
 * Compact relative time: "3m ago", "2d ago", "just now". `now` comes from
 * `useNow()`: a text that reads the time itself stands still (#2472).
 */
export function timeAgo(date: string | number | Date, now: number): string {
	const seconds = Math.max(
		0,
		Math.round((now - new Date(date).getTime()) / 1000)
	);
	for (const [unit, size] of UNITS) {
		if (seconds >= size) {
			return `${Math.floor(seconds / size)}${unit} ago`;
		}
	}
	return "just now";
}

const ENTITIES: Record<string, string> = {
	amp: "&",
	apos: "'",
	gt: ">",
	lt: "<",
	nbsp: " ",
	quot: '"',
};
const BLOCK_END_RE = /<\/(p|div|li|h[1-6]|blockquote|pre|tr)>/gi;
const BR_RE = /<br\s*\/?>/gi;
const TAG_RE = /<[^>]*>/g;
const ENTITY_RE = /&(#x?[0-9a-f]+|[a-z]+);/gi;
const BLANK_LINES_RE = /\n{3,}/g;
const IMAGE_RE = /<img\b([^>]*)>/gi;
const ALT_RE = /\balt="([^"]+)"/i;
const VIDEO_RE = /<iframe\b[^>]*>/gi;
const SPOILER_RE =
	/<(?:span|div)\b[^>]*\bclass="(?:[^"]* )?(?:fm-)?spoiler[ "]/i;
const HOLDER_TAG_RE = /<(\/?)(span|div)\b[^>]*>/gi;

/** The text has a part that its writer hid. */
export const hasSpoiler = (html: string): boolean => SPOILER_RE.test(html);

/** Every spoiler as "(spoiler)", with all that is inside it left out. */
function maskSpoilers(html: string): string {
	let text = "";
	let from = 0;
	/** The element of the open spoiler, and how many of it are open inside. */
	let holder = "";
	let depth = 0;
	for (const match of html.matchAll(HOLDER_TAG_RE)) {
		const [tag, slash, name = ""] = match;
		if (depth === 0) {
			if (hasSpoiler(tag)) {
				text += `${html.slice(from, match.index)}(spoiler)`;
				holder = name;
				depth = 1;
			}
		} else if (name === holder) {
			depth += slash ? -1 : 1;
			if (depth === 0) {
				// The end tag stays: a block still ends its line.
				from = match.index;
			}
		}
	}
	return depth === 0 ? text + html.slice(from) : text;
}

/**
 * Sanitized server HTML → readable plain text (React Native has no HTML view).
 * A spoiler stays hidden, unless the reader asked for it (`spoilers`).
 */
export function htmlToText(html: string, { spoilers = false } = {}): string {
	return (spoilers ? html : maskSpoilers(html))
		.replace(
			IMAGE_RE,
			(_tag, attributes: string) => ALT_RE.exec(attributes)?.[1] ?? "(picture)"
		)
		.replace(VIDEO_RE, "(video)")
		.replace(BR_RE, "\n")
		.replace(BLOCK_END_RE, "\n\n")
		.replace(TAG_RE, "")
		.replace(ENTITY_RE, (match, code: string) => {
			if (code.startsWith("#x") || code.startsWith("#X")) {
				return String.fromCodePoint(Number.parseInt(code.slice(2), 16));
			}
			if (code.startsWith("#")) {
				return String.fromCodePoint(Number.parseInt(code.slice(1), 10));
			}
			return ENTITIES[code.toLowerCase()] ?? match;
		})
		.replace(BLANK_LINES_RE, "\n\n")
		.trim();
}

const pad2 = (n: number) => String(n).padStart(2, "0");
const MINUTES_PER_DAY = 1440;

/** Minutes after midnight → "22:30" (wraps into 0–1439). */
export function formatMinuteOfDay(minutes: number): string {
	const m =
		((Math.round(minutes) % MINUTES_PER_DAY) + MINUTES_PER_DAY) %
		MINUTES_PER_DAY;
	return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
}

/** Step a minute-of-day value by `delta`, wrapping past midnight. */
export const stepMinuteOfDay = (minutes: number, delta: number): number =>
	(((minutes + delta) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;

/** True when `minute` falls in [start, end), with windows wrapping midnight. */
export function inQuietWindow(
	minute: number,
	start: number,
	end: number
): boolean {
	if (start === end) {
		return false;
	}
	return start < end
		? minute >= start && minute < end
		: minute >= start || minute < end;
}

/** Time from `now` (`useNow()`) until `date`: "2d 3h", "45m", "30s", or "now". */
export function formatCountdown(
	date: string | number | Date,
	now: number
): string {
	let seconds = Math.floor((new Date(date).getTime() - now) / 1000);
	if (!Number.isFinite(seconds) || seconds <= 0) {
		return "now";
	}
	const days = Math.floor(seconds / 86_400);
	seconds -= days * 86_400;
	const hours = Math.floor(seconds / 3600);
	seconds -= hours * 3600;
	const minutes = Math.floor(seconds / 60);
	if (days > 0) {
		return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
	}
	if (hours > 0) {
		return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
	}
	return minutes > 0 ? `${minutes}m` : `${seconds}s`;
}

/** For a date of another year than `now`: it says its year. */
export const otherYear = (date: Date, now: number): { year?: "numeric" } =>
	date.getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" };

/**
 * Short local date + time: "Mon, Oct 21, 18:30", in another year "Tue, Dec 29,
 * 2026, 18:30". Midnight is 00:00, not 24:00.
 */
export function formatDateTime(
	date: string | number | Date,
	now: number = Date.now()
): string {
	const d = new Date(date);
	if (Number.isNaN(d.getTime())) {
		return "";
	}
	return d.toLocaleString("en-US", {
		day: "numeric",
		hour: "2-digit",
		hourCycle: "h23",
		minute: "2-digit",
		month: "short",
		weekday: "short",
		...otherYear(d, now),
	});
}

/** The most dollars a price field takes: 7 digits. */
const MAX_TYPED_CENTS = 999_999_999;

/**
 * "12.5" / "12,50" / "$12.50" → 1250 cents; null when not a positive amount.
 * The same grammar as the website and the server.
 */
export function parseDollars(input: string): number | null {
	const cents = dollarsToCents(input);
	return cents !== null && cents <= MAX_TYPED_CENTS ? cents : null;
}

/** Progress ratio clamped to 0–1 (0 when the goal is not positive). */
export const progressRatio = (progress: number, goal: number): number =>
	goal > 0 ? Math.min(1, Math.max(0, progress / goal)) : 0;

/** "1 ticket" / "3 tickets". */
export const plural = (count: number, one: string, many = `${one}s`) =>
	`${formatNumber(count)} ${count === 1 ? one : many}`;

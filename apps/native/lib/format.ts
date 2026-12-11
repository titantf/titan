const integer = new Intl.NumberFormat("en-US");
const compact = new Intl.NumberFormat("en-US", {
	maximumFractionDigits: 1,
	notation: "compact",
});

/** Credits are integer cents → "$12.34". */
export const formatCredits = (cents: number): string =>
	`$${(cents / 100).toLocaleString("en-US", {
		maximumFractionDigits: 2,
		minimumFractionDigits: 2,
	})}`;

export const formatNumber = (value: number): string => integer.format(value);
export const formatCompact = (value: number): string => compact.format(value);

const UNITS: [string, number][] = [
	["y", 31_536_000],
	["mo", 2_592_000],
	["w", 604_800],
	["d", 86_400],
	["h", 3600],
	["m", 60],
];

/** Compact relative time: "3m ago", "2d ago", "just now". */
export function timeAgo(date: string | number | Date): string {
	const seconds = Math.max(
		0,
		Math.round((Date.now() - new Date(date).getTime()) / 1000)
	);
	for (const [unit, size] of UNITS) {
		if (seconds >= size) {
			return `${Math.floor(seconds / size)}${unit} ago`;
		}
	}
	return "just now";
}

/** "coinflip.won" → "Coinflip won" */
export const humanize = (type: string): string => {
	const text = type.replace(/[._-]+/gu, " ").trim();
	return text.charAt(0).toUpperCase() + text.slice(1);
};

const ENTITIES: Record<string, string> = {
	amp: "&",
	apos: "'",
	gt: ">",
	lt: "<",
	nbsp: " ",
	quot: '"',
};
const BLOCK_END_RE = /<\/(?:p|div|li|h[1-6]|blockquote|pre|tr)>/giu;
const BR_RE = /<br\s*\/?>/giu;
const TAG_RE = /<[^>]*>/gu;
const ENTITY_RE = /&(?<entity>#x?[0-9a-f]+|[a-z]+);/giu;
const BLANK_LINES_RE = /\n{3,}/gu;

/** Sanitized server HTML → readable plain text (React Native has no HTML view). */
export function htmlToText(html: string): string {
	return html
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

/** Remaining time until `date`: "2d 3h", "45m", "30s", or "now". */
export function formatCountdown(
	date: string | number | Date,
	now: number = Date.now()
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

/** Short local date + time: "Mon, Oct 21, 18:30". */
export function formatDateTime(date: string | number | Date): string {
	const d = new Date(date);
	if (Number.isNaN(d.getTime())) {
		return "";
	}
	return d.toLocaleString("en-US", {
		day: "numeric",
		hour: "2-digit",
		hour12: false,
		minute: "2-digit",
		month: "short",
		weekday: "short",
	});
}

const DOLLARS_RE = /^\d{1,7}(?:\.\d{1,2})?$/u;
const DOLLAR_SIGN_RE = /^\$/u;
const THOUSANDS_RE = /,/gu;

/** "12.5" / "$12.50" → 1250 cents; null when not a positive amount. */
export function parseDollars(input: string): number | null {
	const value = input
		.trim()
		.replace(DOLLAR_SIGN_RE, "")
		.replace(THOUSANDS_RE, "");
	if (!DOLLARS_RE.test(value)) {
		return null;
	}
	const cents = Math.round(Number(value) * 100);
	return cents > 0 ? cents : null;
}

/** Progress ratio clamped to 0–1 (0 when the goal is not positive). */
export const progressRatio = (progress: number, goal: number): number =>
	goal > 0 ? Math.min(1, Math.max(0, progress / goal)) : 0;

/** "1 ticket" / "3 tickets". */
export const plural = (count: number, one: string, many = `${one}s`) =>
	`${formatNumber(count)} ${count === 1 ? one : many}`;

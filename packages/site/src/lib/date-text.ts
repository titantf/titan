// What a date field (components/core/date-field.tsx) shows and understands.
// The value is the string the browser's own date inputs use, so a form keeps
// its time zone handling (lib/zoned-input.ts). Pure, unit-tested.

/** `YYYY-MM-DD`, `YYYY-MM-DDTHH:mm`, `YYYY-MM` or `HH:mm`. */
export type DateKind = "date" | "datetime" | "month" | "time";

const MONTHS = [
	"January",
	"February",
	"March",
	"April",
	"May",
	"June",
	"July",
	"August",
	"September",
	"October",
	"November",
	"December",
] as const;

/** "Jan" to "Dec". */
export const MONTH_NAMES: readonly string[] = MONTHS.map((name) =>
	name.slice(0, 3)
);

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})/;
const MONTH_RE = /^(\d{4})-(\d{2})/;
const CLOCK_RE = /^\d{2}:\d{2}/;

const YEAR_FIRST_RE = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/;
const NUMBERS_RE = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4})$/;
const DAY_NAME_RE =
	/^(\d{1,2})(?:st|nd|rd|th)?[\s-]*([a-z]+)\.?,?[\s-]*(\d{4})$/i;
const NAME_DAY_RE = /^([a-z]+)\.?\s*(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i;
const YEAR_MONTH_RE = /^(\d{4})[-/.](\d{1,2})$/;
const MONTH_YEAR_RE = /^(\d{1,2})[-/.](\d{4})$/;
const NAME_YEAR_RE = /^([a-z]+)\.?,?[\s-]*(\d{4})$/i;
const TIME_RE = /^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(am|pm)?$/i;
const SHORT_TIME_RE = /^(\d{1,2}?)(\d{2})?\s*(am|pm)?$/i;
const DATE_AND_TIME_RE =
	/^(.*\d{4}|\d{4}[-/.].*\d)(?:\s*,\s*|\s+|T)(\d{1,2}(?::\d{2}(?::\d{2}(?:\.\d+)?)?)?\s*(?:am|pm)?)$/i;

const pad = (n: number | string) => String(n).padStart(2, "0");

/** The value as people read it: "1 Dec 2026, 11:41". "" when it is none. */
export function dateText(value: string, kind: DateKind): string {
	if (kind === "time") {
		return CLOCK_RE.exec(value)?.[0] ?? "";
	}
	if (kind === "month") {
		const month = MONTH_RE.exec(value);
		const name = MONTH_NAMES[Number(month?.[2]) - 1];
		return month && name ? `${name} ${month[1]}` : "";
	}
	const day = DAY_RE.exec(value);
	const name = MONTH_NAMES[Number(day?.[2]) - 1];
	if (!(day && name)) {
		return "";
	}
	const text = `${Number(day[3])} ${name} ${day[1]}`;
	return kind === "datetime" ? `${text}, ${value.slice(11, 16)}` : text;
}

/** 1 to 12 for "dec", "Sept" or "December"; 0 for any other word. */
function monthOf(word: string): number {
	const typed = word.toLowerCase();
	return typed.length < 3
		? 0
		: MONTHS.findIndex((name) => name.toLowerCase().startsWith(typed)) + 1 ||
				(typed === "sept" ? 9 : 0);
}

/** The day, or null for one that does not exist (31 February). */
function dayValue(year: string, month: number, day: number): string | null {
	const at = new Date(Date.UTC(Number(year), month - 1, day));
	return Number(year) >= 1000 &&
		at.getUTCMonth() === month - 1 &&
		at.getUTCDate() === day
		? `${year}-${pad(month)}-${pad(day)}`
		: null;
}

function readDay(text: string, monthFirst: boolean): string | null {
	const iso = YEAR_FIRST_RE.exec(text);
	if (iso) {
		return dayValue(iso[1] ?? "", Number(iso[2]), Number(iso[3]));
	}
	const named = DAY_NAME_RE.exec(text);
	if (named) {
		return dayValue(named[3] ?? "", monthOf(named[2] ?? ""), Number(named[1]));
	}
	const nameFirst = NAME_DAY_RE.exec(text);
	if (nameFirst) {
		return dayValue(
			nameFirst[3] ?? "",
			monthOf(nameFirst[1] ?? ""),
			Number(nameFirst[2])
		);
	}
	const numbers = NUMBERS_RE.exec(text);
	if (!numbers) {
		return null;
	}
	const [, one, mark, two, year = ""] = numbers;
	const first = Number(one);
	const second = Number(two);
	// 12/1 is read as the browser writes its dates; 13/1 can only be a day.
	return (mark === "/" && monthFirst && first <= 12) || second > 12
		? dayValue(year, first, second)
		: dayValue(year, second, first);
}

function readMonth(text: string): string | null {
	const named = NAME_YEAR_RE.exec(text);
	const yearFirst = YEAR_MONTH_RE.exec(text);
	const yearLast = MONTH_YEAR_RE.exec(text);
	const year = named?.[2] ?? yearFirst?.[1] ?? yearLast?.[2] ?? "";
	const month = named
		? monthOf(named[1] ?? "")
		: Number(yearFirst?.[2] ?? yearLast?.[1]);
	return dayValue(year, month, 1)?.slice(0, 7) ?? null;
}

function readTime(text: string, loose: boolean): string | null {
	const time = TIME_RE.exec(text) ?? (loose ? SHORT_TIME_RE.exec(text) : null);
	if (!time) {
		return null;
	}
	const typed = Number(time[1]);
	const half = time[3]?.toLowerCase();
	const minute = Number(time[2] ?? 0);
	if (minute > 59 || (half ? typed < 1 || typed > 12 : typed > 23)) {
		return null;
	}
	const hour = half ? (typed % 12) + (half === "pm" ? 12 : 0) : typed;
	return `${pad(hour)}:${pad(minute)}`;
}

/**
 * The value someone typed, or null while it is none (yet). `loose` is for when
 * they are done: then "9" and "930" are times too, and a date without a time
 * gets `time`. `monthFirst`: 12/1/2026 is 1 December.
 */
export function readDateText(
	typed: string,
	kind: DateKind,
	{
		loose = false,
		monthFirst = false,
		time = "00:00",
	}: { loose?: boolean; monthFirst?: boolean; time?: string } = {}
): string | null {
	const text = typed.trim();
	if (kind === "time") {
		return readTime(text, loose);
	}
	if (kind === "month") {
		return readMonth(text);
	}
	const day = readDay(text, monthFirst);
	if (kind === "date") {
		return day;
	}
	if (day) {
		return loose ? `${day}T${time}` : null;
	}
	const both = DATE_AND_TIME_RE.exec(text);
	const bothDay = both && readDay((both[1] ?? "").trim(), monthFirst);
	const clock = both && readTime(both[2] ?? "", loose);
	return bothDay && clock ? `${bothDay}T${clock}` : null;
}

const EXAMPLES: Record<DateKind, string> = {
	date: "Type a date like 31 Dec 2026.",
	datetime: "Type a date and time like 31 Dec 2026, 18:30.",
	month: "Type a month like Dec 2026.",
	time: "Type a time like 18:30.",
};

/** What is wrong with a field: `bad` text, or a value outside its range. */
export function dateProblem({
	bad,
	kind,
	max,
	min,
	value,
}: {
	bad: boolean;
	kind: DateKind;
	max?: string;
	min?: string;
	value: string;
}): string {
	if (bad) {
		return EXAMPLES[kind];
	}
	// Values of one kind sort as text.
	if (value && min && value < min) {
		return `The earliest is ${dateText(min, kind)}.`;
	}
	if (value && max && value > max) {
		return `The latest is ${dateText(max, kind)}.`;
	}
	return "";
}

/** A day on the calendar: midnight of the browser, whatever the field's zone. */
export function calendarDay(value: string | undefined): Date | undefined {
	const day = DAY_RE.exec(value ?? "");
	return day
		? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]))
		: undefined;
}

/** The day somebody picked on the calendar. */
export const pickedDay = (day: Date): string =>
	`${String(day.getFullYear()).padStart(4, "0")}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;

// Local-time rules of the legacy plugin (`FormatTime("%H" | "%A", GetTime())` on
// the game box): twilight hours, Friday, weekend and Monday boosts. The game
// boxes ran in their region's time zone, so the server evaluates the rules in
// the calling server's region zone at the event's `occurredAt`.
import { zoneOffsetMinutes } from "../core/zone";

const REGION_TIME_ZONES: Readonly<Record<string, string>> = {
	AU: "Australia/Sydney",
	BR: "America/Sao_Paulo",
	EU: "Europe/Berlin",
	HK: "Asia/Hong_Kong",
	RU: "Europe/Moscow",
	SEA: "Asia/Singapore",
	UK: "Europe/London",
	US: "America/New_York",
};

export function regionTimeZone(region: string): string {
	return REGION_TIME_ZONES[region.toUpperCase()] ?? "UTC";
}

export type Weekday =
	| "Sunday"
	| "Monday"
	| "Tuesday"
	| "Wednesday"
	| "Thursday"
	| "Friday"
	| "Saturday";

export interface LocalTime {
	/** 0..23 */
	hour: number;
	/** 1..12 */
	month: number;
	timeZone: string;
	weekday: Weekday;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
	let f = formatters.get(timeZone);
	if (!f) {
		f = new Intl.DateTimeFormat("en-US", {
			hour: "numeric",
			hourCycle: "h23",
			month: "numeric",
			timeZone,
			weekday: "long",
		});
		formatters.set(timeZone, f);
	}
	return f;
}

export function localTime(at: Date, region: string): LocalTime {
	const timeZone = regionTimeZone(region);
	const parts = formatter(timeZone).formatToParts(at);
	const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
	return {
		hour: Number(get("hour")) % 24,
		month: Number(get("month")),
		timeZone,
		weekday: get("weekday") as Weekday,
	};
}

/**
 * The region's clock for the game's menus. The machines run in UTC, so the
 * plugin adds `offsetSeconds` to the time it is (titantf/titan#4039).
 */
export function regionClock(at: Date, region: string) {
	const { hour, timeZone, weekday } = localTime(at, region);
	const offsetSeconds = zoneOffsetMinutes(timeZone, at.getTime()) * 60;
	return { hour, offsetSeconds, timeZone, weekday };
}

/** Legacy twilight hours: `%H` between 00 and 08 inclusive. */
export const isTwilight = (t: LocalTime) => t.hour >= 0 && t.hour <= 8;
export const isWeekend = (t: LocalTime) =>
	t.weekday === "Saturday" || t.weekday === "Sunday";

/** Legacy "titan.tf" name tag bonus (Friday XP, weekend gems): name contains it and not "suck". */
export const hasNameTag = (name: string | null | undefined) => {
	const n = (name ?? "").toLowerCase();
	return n.includes("titan.tf") && !n.includes("suck");
};

/** UTC day key of a date (wall-clock daily caps). */
export const utcDayKey = (d: Date) => d.toISOString().slice(0, 10);

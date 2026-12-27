/**
 * The New Year on titan.tf (#1540): which midnight it is, whether this browser
 * has shown it, and the words for it. Midnight goes round the world one time
 * zone at a time, 27 of them, from Kiritimati (UTC+14) at 10:00 UTC on
 * 31 December to Baker Island (UTC-12) at 12:00 UTC on 1 January. The zones and
 * the places match the game servers' show (`NY_*` and `g_sNYPlaces` in
 * game/tf/addons/sourcemod/scripting/titan-seasonal/newyear_pure.sp): change
 * both together. The visitor's own midnight comes on top, which may be on the
 * half or quarter hour (India, Nepal).
 *
 * No React and no clock of its own: `now` is always passed in.
 */
import { wallToInstant } from "@/lib/zone";

/** Hours ahead of UTC of the first midnight and of the last. */
export const FIRST_ZONE = 14;
export const LAST_ZONE = -12;

/**
 * Who is at midnight, by whole hours ahead of UTC (14 down to -12). Since 2026
 * Calgary stays at UTC-6 and Vancouver at UTC-7 all year.
 */
export const PLACES: readonly (readonly string[])[] = [
	["Kiritimati"],
	["Auckland", "Samoa"],
	["Fiji"],
	["Sydney", "Melbourne"],
	["Brisbane", "Guam"],
	["Tokyo", "Seoul"],
	["Singapore", "Hong Kong", "Perth"],
	["Bangkok", "Jakarta"],
	["Dhaka", "Bishkek"],
	["Karachi", "Tashkent", "the Maldives"],
	["Dubai", "Mauritius"],
	["Istanbul", "Nairobi", "Moscow"],
	["Cairo", "Athens", "Johannesburg"],
	["Paris", "Berlin", "Lagos"],
	["London", "Lisbon", "Accra"],
	["the Azores", "Cape Verde"],
	["Nuuk"],
	["São Paulo", "Buenos Aires"],
	["Halifax", "Caracas"],
	["New York", "Toronto", "Lima"],
	["Chicago", "Mexico City", "Calgary"],
	["Denver", "Vancouver"],
	["Los Angeles"],
	["Anchorage"],
	["Honolulu", "Tahiti"],
	["Pago Pago"],
	["Baker Island"],
];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * A midnight still plays this long after it struck, for a page that was
 * loading or a tab brought back just then. Later than that it is over: a tab
 * opened late or woken from sleep never replays it.
 */
export const LATE_MS = 30_000;

/** localStorage: the time (epoch ms) of the last midnight this browser showed. */
export const NEW_YEAR_SHOWN_KEY = "titan-new-year-shown";

export interface Midnight {
	/** When it strikes, epoch ms. */
	at: number;
	/** The whole-hour zone it strikes in, or null (only the visitor's own). */
	hours: number | null;
	/** The visitor's own midnight: the bigger show. */
	own: boolean;
	/** The year that begins. */
	year: number;
}

/** The year the next fireworks see in: the one coming, or the one just begun. */
export function yearNear(now: number): number {
	const date = new Date(now);
	return date.getUTCMonth() >= 6
		? date.getUTCFullYear() + 1
		: date.getUTCFullYear();
}

/** When `year` begins `hours` ahead of UTC. */
export const zoneMidnight = (year: number, hours: number): number =>
	Date.UTC(year, 0, 1) - hours * HOUR;

/** When `year` begins on the clocks of an IANA zone ("Asia/Kolkata"). */
export const ownMidnight = (year: number, zone: string): number =>
	wallToInstant(Date.UTC(year, 0, 1), zone);

/**
 * Every midnight of one New Year in the order they strike: the 27 zones and
 * the visitor's own, which is one of the 27 or stands between two of them.
 */
export function midnightsOf(year: number, zone: string): Midnight[] {
	const own = ownMidnight(year, zone);
	const all: Midnight[] = [];
	for (let hours = FIRST_ZONE; hours >= LAST_ZONE; hours -= 1) {
		const at = zoneMidnight(year, hours);
		all.push({ at, hours, own: at === own, year });
	}
	if (!all.some((midnight) => midnight.own)) {
		all.push({ at: own, hours: null, own: true, year });
		all.sort((a, b) => a.at - b.at);
	}
	return all;
}

/** The midnight that has just struck (LATE_MS), or null. */
export function midnightNow(now: number, zone: string): Midnight | null {
	return (
		midnightsOf(yearNear(now), zone).findLast(
			({ at }) => at <= now && now < at + LATE_MS
		) ?? null
	);
}

/** How long until the next midnight, or null after the last one. */
export function untilNextMidnight(now: number, zone: string): number | null {
	const next = midnightsOf(yearNear(now), zone).find(({ at }) => at > now);
	return next ? next.at - now : null;
}

/**
 * The year the New Year look is for, or null outside it: while the visitor's
 * own date is 31 December or 1 January, and while midnight is still going
 * round the world.
 */
export function newYearLook(now: number, zone: string): number | null {
	const year = yearNear(now);
	const own = ownMidnight(year, zone);
	const theirDays = now >= own - DAY && now < own + DAY;
	const goingRound =
		now >= zoneMidnight(year, FIRST_ZONE) &&
		now < zoneMidnight(year, LAST_ZONE) + 2 * MINUTE;
	return theirDays || goingRound ? year : null;
}

/** The part of `Storage` a claim uses. */
export interface ShownStorage {
	getItem: (key: string) => string | null;
	setItem: (key: string, value: string) => void;
}

/**
 * Takes the midnight at `at` for this tab: true once per browser, false when
 * any tab has shown it or a later one. A stored time far ahead (a device clock
 * that was wrong once) does not count. Without storage it is true.
 */
export function claimMidnight(store: ShownStorage | null, at: number): boolean {
	try {
		const last = Number(store?.getItem(NEW_YEAR_SHOWN_KEY) ?? 0);
		if (last >= at && last < at + 3 * DAY) {
			return false;
		}
		store?.setItem(NEW_YEAR_SHOWN_KEY, String(at));
	} catch {
		// Storage blocked or full: this tab still remembers what it showed.
	}
	return true;
}

/** "a", "a and b", "a, b and c". */
function listed(names: readonly string[]): string {
	const last = names.at(-1) ?? "";
	return names.length > 1
		? `${names.slice(0, -1).join(", ")} and ${last}`
		: last;
}

/** The places of a zone in words: "Karachi, Tashkent and the Maldives". */
export const placesOf = (hours: number): string =>
	listed(PLACES[FIRST_ZONE - hours] ?? []);

/** The line under the fireworks: a greeting and who has just reached midnight. */
export function newYearLine({ hours, own, year }: Midnight): {
	detail: string;
	title: string;
} {
	const places = hours === null ? "" : placesOf(hours);
	if (!own) {
		return { detail: "Happy New Year!", title: `It's ${year} in ${places}` };
	}
	return {
		detail: places
			? `It's midnight for you, and in ${places}`
			: "It's midnight for you",
		title: `Happy New Year ${year}!`,
	};
}

export const NEW_YEAR_AUTO = "auto";

export interface NewYearPreview {
	/** The zone whose midnight to play, or null for the visitor's own. */
	hours: number | null;
	year: number;
}

// A `+` in an address reads as a space.
const PREVIEW = /^(20\d\d)(?::([ +-]?\d{1,2}))?$/;

/**
 * A `?new-year=` value: `2027` (the look and the visitor's own midnight),
 * `2027:9` (the midnight of UTC+9), `auto` (ends the preview), or null for
 * anything else.
 */
export function parseNewYearPreview(
	raw: string | null | undefined
): NewYearPreview | typeof NEW_YEAR_AUTO | null {
	const value = raw?.trim().toLowerCase();
	if (value === NEW_YEAR_AUTO) {
		return NEW_YEAR_AUTO;
	}
	const [, year, zone] = value?.match(PREVIEW) ?? [];
	if (!year) {
		return null;
	}
	const hours = zone === undefined ? null : Number(zone);
	if (hours !== null && (hours > FIRST_ZONE || hours < LAST_ZONE)) {
		return null;
	}
	return { hours, year: Number(year) };
}

/** The midnight a preview plays. */
export function previewMidnight(
	{ hours, year }: NewYearPreview,
	zone: string
): Midnight {
	if (hours !== null) {
		return { at: zoneMidnight(year, hours), hours, own: false, year };
	}
	const own = midnightsOf(year, zone).find((midnight) => midnight.own);
	return own ?? { at: ownMidnight(year, zone), hours: null, own: true, year };
}

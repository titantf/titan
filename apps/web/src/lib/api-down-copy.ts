/**
 * What the API-down screen says, pure and client-safe (the proxy's 503 page,
 * the error boundaries and /readyz share it).
 *
 *   planned stop set (status file or MAINTENANCE_ETA): "titan.tf is importing data."
 *     with the line "We're bringing everything over from the old titan.tf site. ..."
 *   nothing set (an unplanned outage):                 "titan.tf is updating."
 *   always: "Updates on Discord and the Steam group." (real links)
 *   a time ahead:            "Back about 16:30 SGT (4:30 PM your time)."
 *   no, an invalid or a passed time:                   "Back soon."
 *
 * The SGT part is rendered by the server; the "your time" part is added in
 * the browser after hydration and left out when the visitor's clock reads
 * the same as SGT. Never an invented time.
 */

import { EXTERNAL_LINKS } from "./legacy-redirects";

/** A planned stop as the server knows it (lib/maintenance-status.ts). */
export interface DownStatus {
	/** When the site is back (ISO time with an offset), or null. */
	until: string | null;
	/** Phrase for the headline ("importing data"); null when no stop is planned. */
	what: string | null;
}

export const NOTHING_SET: DownStatus = { until: null, what: null };

/** How often the API-down screen asks `/readyz` whether the API is back. */
export const API_DOWN_RECHECK_MS = 30_000;

export const UNPLANNED_TITLE = "titan.tf is updating.";
export const DEFAULT_WHAT = "importing data";
export const WHAT_MAX_LENGTH = 40;
export const BACK_SOON = "Back soon.";

/** Retry-After bounds and the value without a time (seconds). */
export const RETRY_AFTER_MIN = 30;
export const RETRY_AFTER_MAX = 3600;
export const RETRY_AFTER_NO_TIME = 120;

/** `/readyz` headers that carry the status to the browser (never the file). */
export const UNTIL_HEADER = "x-maintenance-until";
export const WHAT_HEADER = "x-maintenance-what";

const SGT = "Asia/Singapore";
/** An ISO time must name its offset: a bare local time is ambiguous. */
const ISO_WITH_OFFSET =
	/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/i;
const CONTROL_CHARS = /\p{Cc}/gu;
const SPACES = /\s+/g;
const TRAILING_DOTS = /[.\s]+$/;

/**
 * The headline phrase from a status file: plain text (React and the status
 * page escape it), one line, without a trailing period, at most 40
 * characters. Anything else (too long, empty, not a string) is null.
 */
export function cleanWhat(value: unknown): string | null {
	if (typeof value !== "string") {
		return null;
	}
	const text = value
		.replace(CONTROL_CHARS, " ")
		.replace(SPACES, " ")
		.replace(TRAILING_DOTS, "")
		.trim();
	return text && text.length <= WHAT_MAX_LENGTH ? text : null;
}

/** `value` when it is an ISO time with an offset (the moment is unambiguous), else null. */
export function cleanUntil(value: unknown): string | null {
	if (typeof value !== "string") {
		return null;
	}
	const text = value.trim();
	return ISO_WITH_OFFSET.test(text) && !Number.isNaN(Date.parse(text))
		? text
		: null;
}

/** The time as a Date when it is valid and still ahead of `now`. */
export function upcomingTime(
	until: string | null | undefined,
	now: number = Date.now()
): Date | null {
	const text = cleanUntil(until);
	if (!text) {
		return null;
	}
	const at = Date.parse(text);
	return at > now ? new Date(at) : null;
}

export const apiDownTitle = (status: DownStatus): string =>
	status.what ? `titan.tf is ${status.what}.` : UNPLANNED_TITLE;

/**
 * What an import is, under the headline: only for the default phrase (the
 * runbooks' "importing data"); a status file with its own phrase gets no
 * extra line, and an unplanned outage never claims an import.
 */
export const IMPORT_DETAIL =
	"We're bringing everything over from the old titan.tf site. The site stays closed until the import is done.";

export const detailLine = (status: DownStatus): string | null =>
	status.what === DEFAULT_WHAT ? IMPORT_DETAIL : null;

/**
 * Where to follow along while the site is closed: the community Discord and
 * the Steam group, the same addresses the site links elsewhere
 * (lib/legacy-redirects.ts). Rendered as "Updates on Discord and the Steam
 * group.".
 */
export const FOLLOW_LINKS = [
	{ href: EXTERNAL_LINKS.discord, label: "Discord" },
	{ href: EXTERNAL_LINKS.steamGroup, label: "Steam group" },
] as const;

const SGT_FORMAT = new Intl.DateTimeFormat("en-GB", {
	hour: "2-digit",
	hourCycle: "h23",
	minute: "2-digit",
	timeZone: SGT,
});

/** "16:30 SGT" for a time ahead, or null (then the screen says "Back soon."). */
export function sgtTime(
	until: string | null | undefined,
	now: number = Date.now()
): string | null {
	const at = upcomingTime(until, now);
	return at ? `${SGT_FORMAT.format(at)} SGT` : null;
}

/** The second line without the visitor's time: "Back about 16:30 SGT." or "Back soon.". */
export function backLine(
	until: string | null | undefined,
	now: number = Date.now()
): string {
	const sgt = sgtTime(until, now);
	return sgt ? `Back about ${sgt}.` : BACK_SOON;
}

const wallClock = (at: Date, timeZone: string | undefined): string =>
	new Intl.DateTimeFormat("en-GB", {
		day: "2-digit",
		hour: "2-digit",
		hourCycle: "h23",
		minute: "2-digit",
		month: "2-digit",
		timeZone,
		year: "numeric",
	}).format(at);

/**
 * "4:30 PM your time" for the visitor's zone (`timeZone`, default the
 * browser's), or null when that zone's clock reads the same as SGT at that
 * moment (no point saying it twice).
 */
export function localTimePart(until: Date, timeZone?: string): string | null {
	if (wallClock(until, timeZone) === wallClock(until, SGT)) {
		return null;
	}
	const local = new Intl.DateTimeFormat("en-US", {
		hour: "numeric",
		minute: "2-digit",
		timeZone,
	}).format(until);
	return `${local} your time`;
}

/** Retry-After (seconds) of the API-down 503: until the time, 30 s to 1 h; 120 without one. */
export function retryAfterSeconds(
	until: string | null | undefined,
	now: number = Date.now()
): number {
	const at = upcomingTime(until, now);
	if (!at) {
		return RETRY_AFTER_NO_TIME;
	}
	const seconds = Math.ceil((at.getTime() - now) / 1000);
	return Math.min(Math.max(seconds, RETRY_AFTER_MIN), RETRY_AFTER_MAX);
}

/** The status as `/readyz` headers (the phrase URI-encoded: headers are ASCII). */
export function statusHeaders(status: DownStatus): Record<string, string> {
	const headers: Record<string, string> = {};
	if (status.what) {
		headers[WHAT_HEADER] = encodeURIComponent(status.what);
	}
	if (status.until) {
		headers[UNTIL_HEADER] = status.until;
	}
	return headers;
}

const decode = (value: string): string | null => {
	try {
		return decodeURIComponent(value);
	} catch {
		return null;
	}
};

/** The status the browser reads back from `/readyz`, cleaned like the file. */
export function statusFromHeaders(headers: Headers): DownStatus {
	const what = headers.get(WHAT_HEADER);
	return {
		until: cleanUntil(headers.get(UNTIL_HEADER)),
		what: what ? cleanWhat(decode(what)) : null,
	};
}

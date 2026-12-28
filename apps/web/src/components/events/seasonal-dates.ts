// The date lines of a seasonal event (titantf/titan#144). Every event runs on
// whole UTC days or at a UTC time, so all of it is said in UTC: the server and
// every browser print the same line. A start later in the day says its time:
// New Year opens at 16:00 UTC, which is already the next day in Asia. It closes
// at 16:00 UTC too, so its last day is not a whole one: the end says its time.
import type { SeasonalEvent } from "@hype/contracts/seasonal-events";

import { countLabel } from "@/lib/format";

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

const utc = (options: Intl.DateTimeFormatOptions) =>
	new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" });
const DAY = utc({ day: "numeric" });
const DAY_MONTH = utc({ day: "numeric", month: "long" });
const FULL = utc({ day: "numeric", month: "long", year: "numeric" });
const TIME = utc({ hour: "2-digit", hourCycle: "h23", minute: "2-digit" });

type Dates = Pick<SeasonalEvent, "endsAt" | "startsAt">;

/** `endsAt` is the first moment after the event: its last day is just before. */
const lastMoment = (event: Dates): number => Date.parse(event.endsAt) - 1;

/** A moment later in the day than midnight UTC: "2 January 2027, 16:00 UTC". */
const withTime = (at: Date): string =>
	`${FULL.format(at)}, ${TIME.format(at)} UTC`;

/** "6 to 20 February 2027", "1 December 2026 to 28 February 2027", or one day. */
export function seasonalDates(event: Dates): string {
	const first = new Date(event.startsAt);
	const last = new Date(lastMoment(event));
	const until = FULL.format(last);
	if (FULL.format(first) === until) {
		return until;
	}
	if (first.getTime() % DAY_MS !== 0) {
		const end = new Date(event.endsAt);
		const midnight = end.getTime() % DAY_MS === 0;
		return `${withTime(first)}, to ${midnight ? until : withTime(end)}`;
	}
	if (first.getUTCFullYear() !== last.getUTCFullYear()) {
		return `${FULL.format(first)} to ${until}`;
	}
	const short = first.getUTCMonth() === last.getUTCMonth() ? DAY : DAY_MONTH;
	return `${short.format(first)} to ${until}`;
}

/** The largest whole unit of a wait: "2 days", "5 hours", "1 minute". */
function wholeWait(ms: number): string {
	if (ms >= DAY_MS) {
		return countLabel(Math.floor(ms / DAY_MS), "day");
	}
	if (ms >= HOUR_MS) {
		return countLabel(Math.floor(ms / HOUR_MS), "hour");
	}
	return countLabel(Math.max(1, Math.floor(ms / MINUTE_MS)), "minute");
}

/**
 * "Ends in 12 days", "Starts in 5 hours"; "Ended" once it is over. It counts
 * whole days that are left, not dates, as the campaign page and every other
 * countdown of the site do: both name the same number at the same moment.
 */
export function seasonalCountdown(
	event: Dates & Pick<SeasonalEvent, "status">,
	now: number
): string {
	if (event.status === "past") {
		return "Ended";
	}
	const current = event.status === "current";
	const verb = current ? "Ends" : "Starts";
	const left = Date.parse(current ? event.endsAt : event.startsAt) - now;
	return left > 0 ? `${verb} in ${wholeWait(left)}` : `${verb} now`;
}

/**
 * When the page needs its events again: one starts or ends, or the next UTC
 * day begins, which can bring one under "Coming up".
 */
export function nextSeasonalChange(
	events: readonly Dates[],
	now: number
): number {
	const nextDay = (Math.floor(now / DAY_MS) + 1) * DAY_MS;
	const turns = events
		.flatMap(({ endsAt, startsAt }) => [
			Date.parse(startsAt),
			Date.parse(endsAt),
		])
		.filter((at) => at > now);
	return Math.min(nextDay, ...turns);
}

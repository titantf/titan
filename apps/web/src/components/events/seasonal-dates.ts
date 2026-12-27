// The date lines of a seasonal event (titantf/titan#144). Every event runs on
// whole UTC days or at a UTC time, so all of it is said in UTC: the server and
// every browser print the same line.
import type { SeasonalEvent } from "@hype/contracts/seasonal-events";

const DAY_MS = 86_400_000;

const utc = (options: Intl.DateTimeFormatOptions) =>
	new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" });
const DAY = utc({ day: "numeric" });
const DAY_MONTH = utc({ day: "numeric", month: "long" });
const FULL = utc({ day: "numeric", month: "long", year: "numeric" });

type Dates = Pick<SeasonalEvent, "endsAt" | "startsAt">;

/** `endsAt` is the first moment after the event: its last day is just before. */
const lastMoment = (event: Dates): number => Date.parse(event.endsAt) - 1;

/** "6 to 20 February 2027", "1 December 2026 to 28 February 2027", or one day. */
export function seasonalDates(event: Dates): string {
	const first = new Date(event.startsAt);
	const last = new Date(lastMoment(event));
	const until = FULL.format(last);
	if (FULL.format(first) === until) {
		return until;
	}
	if (first.getUTCFullYear() !== last.getUTCFullYear()) {
		return `${FULL.format(first)} to ${until}`;
	}
	const short = first.getUTCMonth() === last.getUTCMonth() ? DAY : DAY_MONTH;
	return `${short.format(first)} to ${until}`;
}

/** "Ends in 12 days", "Starts tomorrow"; "Ended" once it is over. */
export function seasonalCountdown(
	event: Dates & Pick<SeasonalEvent, "status">,
	now: number
): string {
	if (event.status === "past") {
		return "Ended";
	}
	const current = event.status === "current";
	const verb = current ? "Ends" : "Starts";
	const at = current ? lastMoment(event) : Date.parse(event.startsAt);
	const days = Math.floor(at / DAY_MS) - Math.floor(now / DAY_MS);
	if (days <= 0) {
		return `${verb} today`;
	}
	return days === 1 ? `${verb} tomorrow` : `${verb} in ${days} days`;
}

/**
 * When what the page says of these events changes next: one starts or ends, or
 * the next UTC day begins.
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

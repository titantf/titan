// Words for one row of the staff events list. Pure, so they are unit-tested.
import type {
	StaffEventRow,
	StaffEventSeries,
	StaffEventState,
} from "@hype/contracts/staff-events-news";

import { formatViewerDateTime } from "@/lib/utc";

import type { Tone } from "../kit/status-pill";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const REPEATS: Record<StaffEventSeries["interval"], string> = {
	day: "daily",
	month: "monthly",
	week: "weekly",
	year: "yearly",
};

/** "Repeats weekly, 6 dates". */
export function seriesNote(series: StaffEventSeries): string {
	const dates = series.dates === 1 ? "1 date" : `${series.dates} dates`;
	return `Repeats ${REPEATS[series.interval]}, ${dates}`;
}

/** "1 h 30 min", "45 min", "2 h". */
export function durationText(ms: number): string {
	const minutes = Math.max(1, Math.round(ms / MINUTE));
	const hours = Math.floor(minutes / 60);
	const rest = minutes % 60;
	if (hours === 0) {
		return `${rest} min`;
	}
	return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/**
 * Second line of the "When" cell: how long it runs, or when it ends once it
 * runs for a day or more. On the viewer's clock; an all-day event is a UTC day.
 */
export function lengthNote(when: {
	allDay?: boolean;
	endAt: string | null;
	startAt: string;
}): string {
	if (!when.endAt) {
		return "No end time";
	}
	const length =
		new Date(when.endAt).getTime() - new Date(when.startAt).getTime();
	if (when.allDay || length === 0) {
		return "All day (UTC)";
	}
	if (length < 0) {
		return `Ends ${formatViewerDateTime(when.endAt)}`;
	}
	return length < DAY
		? durationText(length)
		: `Until ${formatViewerDateTime(when.endAt)}`;
}

/** The date the "When" cell shows: the next date of a series, else the event's own. */
export function shownDate(row: StaffEventRow): {
	allDay: boolean;
	endAt: string | null;
	/** A date of the series other than its first one. */
	next: boolean;
	startAt: string;
} {
	const next = row.series?.next;
	if (next && next.id !== row.id) {
		return {
			allDay: next.endAt === next.startAt,
			endAt: next.endAt,
			next: true,
			startAt: next.startAt,
		};
	}
	return {
		allDay: row.allDay,
		endAt: row.endAt,
		next: false,
		startAt: row.startAt,
	};
}

export const STATE_PILL: Record<
	StaffEventState,
	{ label: string; tone: Tone }
> = {
	live: { label: "Live now", tone: "accent" },
	past: { label: "Past", tone: "neutral" },
	pending: { label: "Needs review", tone: "wait" },
	removed: { label: "Removed", tone: "bad" },
	upcoming: { label: "Upcoming", tone: "good" },
};

/** Toast after an approve: how many dates went public. */
export const approvedText = (updated: number): string =>
	updated > 1 ? `Approved all ${updated} dates` : "Event approved";

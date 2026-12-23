// The in-game news form without its markup: starting values, the checks the
// fields show, and the request body. Staff type From and To on their own clock;
// the values are `datetime-local` strings read in `zone`. Unit-tested.
import {
	IN_GAME_NEWS_BODY_MAX,
	type StaffNewsInput,
	type StaffNewsRow,
} from "@hype/contracts/staff-events-news";

import { fromUtcInputValue, fromViewerInput, toViewerInput } from "@/lib/utc";
import { viewerZone } from "@/lib/zone";
import { shiftInput, typedInstant } from "@/lib/zoned-input";

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
export const WEEK_MS = 7 * DAY_MS;

export interface NewsFormValues {
	body: string;
	/** `YYYY-MM-DDTHH:mm` in `zone`. */
	endsAt: string;
	link: string;
	/** `YYYY-MM-DDTHH:mm` in `zone`. */
	startsAt: string;
	title: string;
	/** The zone both dates are typed in, fixed while the form is open. */
	zone: string;
}

export type NewsFormMode = "new" | "edit" | "again";

/** Field ids of the form (the error of a field is keyed by its id). */
export const NEWS_FIELD = {
	body: "news-body",
	endsAt: "news-ends-at",
	link: "news-link",
	startsAt: "news-starts-at",
	title: "news-title",
} as const;

/** A new entry starts now and runs for a week. */
export function blankNews(
	now: Date = new Date(),
	zone: string = viewerZone()
): NewsFormValues {
	const startsAt = toViewerInput(now, zone);
	return {
		body: "",
		endsAt: shiftInput(startsAt, WEEK_MS),
		link: "",
		startsAt,
		title: "",
		zone,
	};
}

/** Editing keeps everything as it is stored. */
export function newsFromRow(
	row: StaffNewsRow,
	zone: string = viewerZone()
): NewsFormValues {
	return {
		body: row.body,
		endsAt: toViewerInput(row.endsAt, zone),
		link: row.link,
		startsAt: toViewerInput(row.startsAt, zone),
		title: row.title,
		zone,
	};
}

/**
 * How long a run lasts on its own clock (a week is a week, also when the
 * clocks change in it), or null when a date is empty or invalid.
 */
function runLength(
	values: Pick<NewsFormValues, "endsAt" | "startsAt">
): number | null {
	const start = fromUtcInputValue(values.startsAt);
	const end = fromUtcInputValue(values.endsAt);
	return start && end ? Date.parse(end) - Date.parse(start) : null;
}

/** Run again: the same text, starting now, for as long as it ran before. */
export function newsRunAgain(
	row: StaffNewsRow,
	now: Date = new Date(),
	zone: string = viewerZone()
): NewsFormValues {
	const before = newsFromRow(row, zone);
	const ran = runLength(before) ?? 0;
	// A run that was ended at once would give no time at all: use a day then.
	const length = ran >= HOUR_MS ? ran : DAY_MS;
	const startsAt = toViewerInput(now, zone);
	return { ...before, endsAt: shiftInput(startsAt, length), startsAt };
}

/**
 * From changed. While staff have not set To by hand (`follow`), To moves
 * with it and keeps the run length (a week on a new entry); otherwise, or
 * when a date is empty or invalid, only From changes.
 */
export function moveStart(
	values: NewsFormValues,
	startsAt: string,
	follow: boolean
): NewsFormValues {
	const length = runLength(values);
	if (!(follow && length !== null && fromUtcInputValue(startsAt))) {
		return { ...values, startsAt };
	}
	return { ...values, endsAt: shiftInput(startsAt, length), startsAt };
}

const isHttps = (link: string): boolean => {
	try {
		return new URL(link).protocol === "https:";
	} catch {
		return false;
	}
};

/**
 * What is wrong with the values, keyed by field id (null = fine). Empty
 * required fields are caught by the fields themselves (`required`).
 */
export function newsFormErrors(
	values: NewsFormValues
): Record<string, string | null> {
	const start = fromViewerInput(values.startsAt, values.zone);
	const end = fromViewerInput(values.endsAt, values.zone);
	const link = values.link.trim();
	let endsAt: string | null = null;
	if (!end) {
		endsAt = "Enter the date and time it ends.";
	} else if (start && new Date(end).getTime() <= new Date(start).getTime()) {
		endsAt = "To must be after From.";
	}
	return {
		[NEWS_FIELD.body]:
			values.body.length > IN_GAME_NEWS_BODY_MAX
				? `The menu shows at most ${IN_GAME_NEWS_BODY_MAX} characters.`
				: null,
		[NEWS_FIELD.endsAt]: endsAt,
		[NEWS_FIELD.link]:
			link && !isHttps(link)
				? "Use a full https:// link, or leave it empty."
				: null,
		[NEWS_FIELD.startsAt]: start ? null : "Enter the date and time it starts.",
		[NEWS_FIELD.title]: values.title.trim() ? null : "Give the news a title.",
	};
}

/**
 * The request body, or null while a date is missing or invalid. `stored` is
 * the entry being edited: a date staff did not touch is sent back unchanged.
 */
export function newsInput(
	values: NewsFormValues,
	stored?: Pick<StaffNewsRow, "endsAt" | "startsAt">
): StaffNewsInput | null {
	const startsAt = typedInstant(values.startsAt, values.zone, stored?.startsAt);
	const endsAt = typedInstant(values.endsAt, values.zone, stored?.endsAt);
	if (!(startsAt && endsAt)) {
		return null;
	}
	return {
		body: values.body,
		endsAt,
		link: values.link.trim(),
		startsAt,
		title: values.title.trim(),
	};
}

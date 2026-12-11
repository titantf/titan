// Rules and wire conversion of the event form (pure, no React).
import { ApiError } from "@/lib/api-client";

import type { EventFormValues, RepeatInterval } from "./types";
import { toDateInput, toLocalInput } from "./utils";

export const MAX_EVENT_TAGS = 10;
export const MAX_EVENT_BOOSTS = 8;

export const REPEAT_OPTIONS: { label: string; value: RepeatInterval }[] = [
	{ label: "No repeat", value: "none" },
	{ label: "Every day", value: "day" },
	{ label: "Every week", value: "week" },
	{ label: "Every month", value: "month" },
	{ label: "Every year", value: "year" },
];

const HOUR_MS = 3_600_000;
const TRAILING_COMMA_RE = /,$/u;

/** A new event: starts this minute, lasts an hour, nothing else set. */
export function newEventValues(now = new Date()): EventFormValues {
	const start = new Date(now);
	start.setSeconds(0, 0);
	return {
		banner: "",
		boosts: [],
		canRegister: false,
		challengeSetId: null,
		description: "",
		endAt: toLocalInput(new Date(start.getTime() + HOUR_MS)),
		link: "",
		repeatEnd: null,
		repeatInterval: "none",
		serverIp: "",
		startAt: toLocalInput(start),
		system: false,
		tags: [],
		title: "",
	};
}

/** The saved event as input values (local `datetime-local` and `date`). */
export function editEventValues(initial: EventFormValues): EventFormValues {
	return {
		...initial,
		endAt: toLocalInput(initial.endAt),
		repeatEnd: initial.repeatEnd ? toDateInput(initial.repeatEnd) : null,
		startAt: toLocalInput(initial.startAt),
	};
}

/**
 * The request body: times as ISO strings, the repeat end as the last second
 * of its day, and no repeat end when the event does not repeat.
 */
export function eventRequestBody(values: EventFormValues): EventFormValues {
	return {
		...values,
		endAt: new Date(values.endAt).toISOString(),
		repeatEnd:
			values.repeatInterval !== "none" && values.repeatEnd
				? new Date(`${values.repeatEnd}T23:59:59`).toISOString()
				: null,
		startAt: new Date(values.startAt).toISOString(),
	};
}

/** An all-day event is stored with the same start and end. */
export const isAllDay = (values: Pick<EventFormValues, "endAt" | "startAt">) =>
	values.startAt === values.endAt;

/**
 * Turning all-day on pins start and end to midnight of the start day;
 * turning it off ends the event at 23:59 of that day.
 */
export function withAllDay(
	values: EventFormValues,
	allDay: boolean
): EventFormValues {
	const day = values.startAt.slice(0, 10);
	return allDay
		? { ...values, endAt: `${day}T00:00`, startAt: `${day}T00:00` }
		: { ...values, endAt: `${day}T23:59` };
}

/**
 * The toast for a failed save: the first form error, else the first field
 * error as "field: message", else the API message.
 */
export function saveErrorMessage(error: Error): string {
	if (!(error instanceof ApiError)) {
		return "Failed to save the event";
	}
	const details = error.details as
		| { fieldErrors?: Record<string, string[]>; formErrors?: string[] }
		| undefined;
	const first =
		details?.formErrors?.[0] ??
		Object.entries(details?.fieldErrors ?? {})
			.map(([k, v]) => `${k}: ${v[0]}`)
			.at(0);
	return first ?? error.message;
}

/** Adds the typed tag (trimmed, without a trailing comma) unless it is empty, a duplicate or over the limit. */
export function withTag(tags: string[], draft: string): string[] {
	const tag = draft.trim().replace(TRAILING_COMMA_RE, "");
	return tag && !tags.includes(tag) && tags.length < MAX_EVENT_TAGS
		? [...tags, tag]
		: tags;
}

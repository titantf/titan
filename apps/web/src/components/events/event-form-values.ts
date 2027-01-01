// Rules and wire conversion of the event form (pure, no React).
import type { DiscordEventValues } from "@hype/contracts/events";

import { ApiError } from "@/lib/api-client";
import { fromViewerInput, toViewerInput } from "@/lib/utc";
import { viewerZone } from "@/lib/zone";

import { eventFieldProblem } from "./event-field-words";
import type { EventFormValues, RepeatInterval } from "./types";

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
/** How long an event lasts when nobody says. */
const DEFAULT_LENGTH_MS = 2 * HOUR_MS;
const TRAILING_COMMA_RE = /,$/;

/** The instant typed in `zone`, in ms; NaN when it is no date. */
const instant = (value: string, zone: string): number =>
	Date.parse(fromViewerInput(value, zone) ?? "");

/**
 * A new event: starts at a full hour, one to two hours from now (time to have
 * it approved and to tell people), lasts two hours, nothing else set.
 */
export function newEventValues(
	now = new Date(),
	zone = viewerZone()
): EventFormValues {
	const inTwoHours = toViewerInput(now.getTime() + 2 * HOUR_MS, zone);
	const startAt = `${inTwoHours.slice(0, 13)}:00`;
	return {
		banner: "",
		boosts: [],
		canRegister: false,
		challengeSetId: null,
		coHostIds: [],
		contractIds: [],
		description: "",
		endAt: toViewerInput(instant(startAt, zone) + DEFAULT_LENGTH_MS, zone),
		hostId: null,
		link: "",
		repeatEnd: null,
		repeatInterval: "none",
		serverIp: "",
		startAt,
		system: false,
		tags: [],
		title: "",
	};
}

/**
 * The saved event as input values (`datetime-local` in `zone`, the viewer's;
 * the last day of a series in the zone it repeats in). Run it in the browser:
 * the server doesn't know the viewer's time zone.
 */
export function editEventValues(
	initial: Omit<EventFormValues, "campaign">,
	zone = viewerZone()
): EventFormValues {
	return {
		...initial,
		// The form keeps the campaign on its own (event-campaign-draft.ts).
		campaign: undefined,
		hostId: initial.hostId ?? null,
		endAt: toViewerInput(initial.endAt, zone),
		repeatEnd: initial.repeatEnd
			? toViewerInput(initial.repeatEnd, initial.timeZone ?? zone).slice(0, 10)
			: null,
		startAt: toViewerInput(initial.startAt, zone),
	};
}

/** What a series was saved with: as the server sent it, times as ISO strings. */
type SavedTimes = Pick<EventFormValues, "repeatEnd" | "startAt" | "timeZone">;

/** The start is the saved one, to the minute the form shows. */
const sameStart = (values: EventFormValues, zone: string, saved: SavedTimes) =>
	values.startAt === toViewerInput(saved.startAt, zone);

/**
 * The zone whose calendar the last day of a series is on: the one the series
 * repeats in. The server moves it to the editor's zone with a new start.
 */
export const repeatEndZone = (
	values: EventFormValues,
	zone: string,
	saved?: SavedTimes
): string =>
	saved?.timeZone && sameStart(values, zone, saved) ? saved.timeZone : zone;

/**
 * The end of the last day of a series, null without one. Not touched, it is
 * sent as it was saved: worked out again from its day by an editor in another
 * zone, it moved by hours and took the last date of the series with it.
 */
function repeatEndOf(
	values: EventFormValues,
	zone: string,
	saved?: SavedTimes
): string | null {
	const { repeatEnd, repeatInterval } = values;
	if (repeatInterval === "none" || !repeatEnd) {
		return null;
	}
	const lastDayZone = repeatEndZone(values, zone, saved);
	if (saved?.repeatEnd && sameStart(values, zone, saved)) {
		const day = toViewerInput(saved.repeatEnd, lastDayZone).slice(0, 10);
		if (day === repeatEnd) {
			return saved.repeatEnd;
		}
	}
	return fromViewerInput(`${repeatEnd}T23:59:59`, lastDayZone);
}

/**
 * The request body: times typed in `zone` as ISO strings and the zone itself
 * (a repeating event keeps its local time there), the repeat end as
 * the last second of its day, and no repeat end when the event does not
 * repeat. `saved` is the event an edit started from. A start or end that is no
 * date is sent empty, and the API refuses it.
 */
export function eventRequestBody(
	values: EventFormValues,
	zone = viewerZone(),
	saved?: SavedTimes
): EventFormValues {
	return {
		...values,
		endAt: fromViewerInput(values.endAt, zone) ?? "",
		repeatEnd: repeatEndOf(values, zone, saved),
		startAt: fromViewerInput(values.startAt, zone) ?? "",
		timeZone: zone,
	};
}

/**
 * For everyone, or for the guild alone (#6338). A guild plans who comes, so
 * its members can answer unless the switch is turned off again.
 */
export const withAudience = (
	values: EventFormValues,
	guildOnly: boolean
): EventFormValues => ({
	...values,
	canRegister: values.canRegister || guildOnly,
	guildOnly,
});

/** What a guild's event is saved with: it has no campaign and one date. */
export const guildEventValues = (values: EventFormValues): EventFormValues => ({
	...values,
	campaign: undefined,
	repeatEnd: null,
	repeatInterval: "none",
});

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
 * How long the event lasts in ms (0: all-day), or null while a time is missing
 * or the end is before the start.
 */
export function eventLength(
	values: Pick<EventFormValues, "endAt" | "startAt">,
	zone = viewerZone()
): number | null {
	const ms = instant(values.endAt, zone) - instant(values.startAt, zone);
	return ms >= 0 ? ms : null;
}

/**
 * The event moved to a new start, still `length` ms long; an all-day event
 * stays all-day. The end stays where it is without a length, or while the start
 * is empty or its year is half-typed ("0002").
 */
export function withStart(
	values: EventFormValues,
	startAt: string,
	length: number | null,
	zone = viewerZone()
): EventFormValues {
	const moved = { ...values, startAt };
	const start = instant(startAt, zone);
	if (length === null || Number.isNaN(start) || startAt.startsWith("0")) {
		return moved;
	}
	return length === 0
		? withAllDay(moved, true)
		: { ...moved, endAt: toViewerInput(start + length, zone) };
}

/**
 * The form filled in from a Discord event. What Discord does not have (a
 * banner, details, a server) stays as it is; without an end time the event
 * keeps its length, and an all-day one gets the default length.
 */
export function withDiscordEvent(
	values: EventFormValues,
	event: DiscordEventValues,
	zone = viewerZone()
): EventFormValues {
	const moved = withStart(
		values,
		toViewerInput(event.startAt, zone),
		eventLength(values, zone) || DEFAULT_LENGTH_MS,
		zone
	);
	return {
		...moved,
		banner: event.banner || values.banner,
		description: event.description || values.description,
		endAt: event.endAt ? toViewerInput(event.endAt, zone) : moved.endAt,
		link: event.link || values.link,
		serverIp: event.serverIp || values.serverIp,
		title: event.title,
	};
}

/**
 * The co-hosts to send: undefined when they are as saved, so the server keeps
 * its list (another host may have changed it since the form opened).
 */
export function changedCoHosts(
	ids: string[],
	saved: string[] = []
): string[] | undefined {
	const same =
		ids.length === saved.length && ids.every((id) => saved.includes(id));
	return same ? undefined : ids;
}

/**
 * What a failed save says: the first form error, else what to change in the
 * first refused field, else the API message.
 */
export function saveErrorMessage(error: unknown): string {
	if (!(error instanceof ApiError)) {
		return "Failed to save the event";
	}
	const details = error.details as
		| { fieldErrors?: Record<string, string[]>; formErrors?: string[] }
		| undefined;
	const [field] = Object.keys(details?.fieldErrors ?? {});
	return (
		details?.formErrors?.[0] ??
		(field ? eventFieldProblem(field) : error.message)
	);
}

/** Adds the typed tag (trimmed, without a trailing comma) unless it is empty, a duplicate or over the limit. */
export function withTag(tags: string[], draft: string): string[] {
	const tag = draft.trim().replace(TRAILING_COMMA_RE, "");
	return tag && !tags.includes(tag) && tags.length < MAX_EVENT_TAGS
		? [...tags, tag]
		: tags;
}

// What the seasonal event form holds while staff type (titantf/titan#144),
// and how it becomes the body the API takes.
import {
	isSeasonalHref,
	SEASONAL_EVENT_KINDS,
	SEASONAL_EVENT_LIMITS,
	type SeasonalEventInput,
	type SeasonalEventKind,
	type StaffSeasonalEvent,
} from "@hype/contracts/seasonal-events";

import { fromViewerInput, toViewerInput } from "@/lib/utc";
import { viewerZone } from "@/lib/zone";
import { shiftInput, typedInstant } from "@/lib/zoned-input";

export interface SeasonalLinkDraft {
	href: string;
	/** Stable while the form is open, for the row's React key. */
	key: number;
	label: string;
}

export interface SeasonalDraft {
	banner: string;
	/** `datetime-local` value, in `zone`. */
	endsAt: string;
	kind: SeasonalEventKind;
	links: SeasonalLinkDraft[];
	published: boolean;
	/** One reward per line. */
	rewards: string;
	/** `datetime-local` value, in `zone`. */
	startsAt: string;
	summary: string;
	title: string;
	/** The zone both dates are typed in, fixed while the form is open. */
	zone: string;
}

const KIND_LABELS: Record<SeasonalEventKind, string> = {
	anniversary: "Anniversary",
	halloween: "Halloween",
	"lunar-new-year": "Lunar New Year",
	other: "Other",
	smissmas: "Smissmas",
};

export const SEASONAL_KIND_CHOICES = SEASONAL_EVENT_KINDS.map((value) => ({
	label: KIND_LABELS[value],
	value,
}));

/** The form of a new event, or of `event` when staff change one. */
export function seasonalDraftOf(
	event?: StaffSeasonalEvent,
	zone: string = viewerZone()
): SeasonalDraft {
	return {
		banner: event?.banner ?? "",
		endsAt: toViewerInput(event?.endsAt, zone),
		kind: event?.kind ?? "other",
		links: (event?.links ?? []).map((link, key) => ({ ...link, key })),
		published: event?.published ?? true,
		rewards: (event?.rewards ?? []).join("\n"),
		startsAt: toViewerInput(event?.startsAt, zone),
		summary: event?.summary ?? "",
		title: event?.title ?? "",
		zone,
	};
}

/** `links` with an empty row at the end. */
export const withLinkRow = (
	links: readonly SeasonalLinkDraft[]
): SeasonalLinkDraft[] => [
	...links,
	{
		href: "",
		key: links.reduce((max, link) => Math.max(max, link.key), -1) + 1,
		label: "",
	},
];

const rewardLines = (text: string): string[] =>
	text
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean);

/** Rows with something in them; an untouched row is not a mistake. */
const filledLinks = (links: readonly SeasonalLinkDraft[]) =>
	links
		.map(({ href, label }) => ({ href: href.trim(), label: label.trim() }))
		.filter(({ href, label }) => href || label);

const HREF_HINT = "Use a page on this site (/advent) or an https address.";

function linksError(links: readonly SeasonalLinkDraft[]): string | null {
	const filled = filledLinks(links);
	if (filled.some(({ href, label }) => !(href && label))) {
		return "Give every link a name and an address.";
	}
	return filled.every(({ href }) => isSeasonalHref(href)) ? null : HREF_HINT;
}

function rewardsError(text: string): string | null {
	const lines = rewardLines(text);
	if (lines.length > SEASONAL_EVENT_LIMITS.rewards) {
		return `List at most ${SEASONAL_EVENT_LIMITS.rewards} rewards.`;
	}
	return lines.some((line) => line.length > SEASONAL_EVENT_LIMITS.reward)
		? `Keep each reward under ${SEASONAL_EVENT_LIMITS.reward} characters.`
		: null;
}

function endError(draft: SeasonalDraft): string | null {
	const start = fromViewerInput(draft.startsAt, draft.zone);
	const end = fromViewerInput(draft.endsAt, draft.zone);
	return start && end && Date.parse(end) <= Date.parse(start)
		? "The event must end after it starts."
		: null;
}

const blank = (text: string): string | null =>
	text.trim() ? null : "This field is required.";

/** What is wrong with each field, or null. */
export function seasonalDraftErrors(
	draft: SeasonalDraft
): Record<
	"banner" | "endsAt" | "links" | "rewards" | "summary" | "title",
	string | null
> {
	const banner = draft.banner.trim();
	return {
		banner: banner && !isSeasonalHref(banner) ? HREF_HINT : null,
		endsAt: endError(draft),
		links: linksError(draft.links),
		rewards: rewardsError(draft.rewards),
		summary: blank(draft.summary),
		title: blank(draft.title),
	};
}

/**
 * The body to send; null while a date is missing. `stored` is the event being
 * changed: a date staff did not touch is sent back as it was.
 */
export function seasonalInputOf(
	draft: SeasonalDraft,
	stored?: Pick<StaffSeasonalEvent, "endsAt" | "startsAt">
): SeasonalEventInput | null {
	const startsAt = typedInstant(draft.startsAt, draft.zone, stored?.startsAt);
	const endsAt = typedInstant(draft.endsAt, draft.zone, stored?.endsAt);
	if (!(startsAt && endsAt)) {
		return null;
	}
	return {
		banner: draft.banner.trim(),
		endsAt,
		kind: draft.kind,
		links: filledLinks(draft.links),
		published: draft.published,
		rewards: rewardLines(draft.rewards),
		startsAt,
		summary: draft.summary.trim(),
		title: draft.title.trim(),
	};
}

/** `days` after a `datetime-local` value, same time; "" when there is none yet. */
export const daysAfter = (value: string, days: number): string =>
	shiftInput(value, days * 86_400_000);

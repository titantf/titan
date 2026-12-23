// What the sponsor line form holds while staff type (titantf/titan#99), and
// how it becomes the body the API takes.
import {
	byteLength,
	hasHiddenCharacter,
	isSponsorHref,
	SPONSOR_LINE_LIMITS,
	SPONSOR_SURFACES,
	type SponsorLineInput,
	type SponsorSurface,
	type StaffSponsorLine,
} from "@hype/contracts/sponsor-lines";

import { fromViewerInput, toViewerInput } from "@/lib/utc";
import { viewerZone } from "@/lib/zone";
import { shiftInput, typedInstant } from "@/lib/zoned-input";

export interface SponsorDraft {
	/** `datetime-local` value, in `zone`. */
	endsAt: string;
	href: string;
	note: string;
	price: string;
	sponsor: string;
	/** `datetime-local` value, in `zone`. */
	startsAt: string;
	surfaces: SponsorSurface[];
	text: string;
	/** The zone both dates are typed in, fixed while the form is open. */
	zone: string;
}

export const SURFACE_LABELS: Record<SponsorSurface, string> = {
	game: "In-game chat",
	site: "Chat page",
};

/** The form of a new line, or of `line` when staff change one. */
export function sponsorDraftOf(
	line?: StaffSponsorLine,
	zone: string = viewerZone()
): SponsorDraft {
	return {
		endsAt: toViewerInput(line?.endsAt, zone),
		href: line?.href ?? "",
		note: line?.note ?? "",
		price: line?.price ?? "",
		sponsor: line?.sponsor ?? "",
		startsAt: toViewerInput(line?.startsAt, zone),
		surfaces: line?.surfaces ?? [...SPONSOR_SURFACES],
		text: line?.text ?? "",
		zone,
	};
}

/** `surfaces` with `surface` in or out, always in the same order. */
export const withSurface = (
	surfaces: readonly SponsorSurface[],
	surface: SponsorSurface,
	on: boolean
): SponsorSurface[] =>
	SPONSOR_SURFACES.filter((s) => (s === surface ? on : surfaces.includes(s)));

const REQUIRED = "This field is required.";

function shownError(text: string, max: number): string | null {
	const value = text.trim();
	if (!value) {
		return REQUIRED;
	}
	if (hasHiddenCharacter(value)) {
		return "Use one line of plain text.";
	}
	return byteLength(value) > max
		? `Too long for the game chat: accents and emoji count for more than one of the ${max} characters.`
		: null;
}

function endError(draft: SponsorDraft): string | null {
	const start = fromViewerInput(draft.startsAt, draft.zone);
	const end = fromViewerInput(draft.endsAt, draft.zone);
	return start && end && Date.parse(end) <= Date.parse(start)
		? "The line must end after it starts."
		: null;
}

/** What is wrong with each field, or null. */
export function sponsorDraftErrors(
	draft: SponsorDraft
): Record<
	"endsAt" | "href" | "price" | "sponsor" | "surfaces" | "text",
	string | null
> {
	return {
		endsAt: endError(draft),
		href: isSponsorHref(draft.href.trim())
			? null
			: "Use an https address, such as https://example.com.",
		price: draft.price.trim() ? null : REQUIRED,
		sponsor: shownError(draft.sponsor, SPONSOR_LINE_LIMITS.sponsor),
		surfaces: draft.surfaces.length > 0 ? null : "Pick at least one place.",
		text: shownError(draft.text, SPONSOR_LINE_LIMITS.text),
	};
}

/**
 * The body to send; null while a date is missing. `stored` is the line being
 * changed: a date staff did not touch is sent back as it was.
 */
export function sponsorInputOf(
	draft: SponsorDraft,
	stored?: Pick<StaffSponsorLine, "endsAt" | "startsAt">
): SponsorLineInput | null {
	const startsAt = typedInstant(draft.startsAt, draft.zone, stored?.startsAt);
	const endsAt = typedInstant(draft.endsAt, draft.zone, stored?.endsAt);
	if (!(startsAt && endsAt)) {
		return null;
	}
	return {
		endsAt,
		href: draft.href.trim(),
		note: draft.note.trim(),
		price: draft.price.trim(),
		sponsor: draft.sponsor.trim(),
		startsAt,
		surfaces: draft.surfaces,
		text: draft.text.trim(),
	};
}

/** `days` after a `datetime-local` value, same time; "" when there is none yet. */
export const daysAfter = (value: string, days: number): string =>
	shiftInput(value, days * 86_400_000);

// What a date field holds while staff type in it (#1476): the text on the
// field's clock, and the instant it stands for. Pure, unit-tested; the hook
// around it is `@/hooks/use-zoned-input`.
import {
	type DateInput,
	fromUtcInputValue,
	fromViewerInput,
	toUtcInputValue,
	toViewerInput,
	validDate,
} from "@/lib/utc";

/**
 * A `datetime-local` value moved by `ms` on its own clock, for the quick
 * buttons: a day later is the same time of day, also when the clocks change
 * in between. Empty or invalid stays as it is.
 */
export function shiftInput(value: string, ms: number): string {
	const wall = fromUtcInputValue(value);
	return wall ? toUtcInputValue(Date.parse(wall) + ms) : value;
}

/**
 * The instant of a value typed in `zone`, or null. A value that still shows
 * `stored` is that very instant: it keeps its seconds, and the right one of
 * the two hours when the clocks go back.
 */
export function typedInstant(
	value: string,
	zone: string,
	stored?: DateInput
): string | null {
	const kept = validDate(stored);
	return kept && toViewerInput(kept, zone) === value
		? kept.toISOString()
		: fromViewerInput(value, zone);
}

export interface ZonedDraft {
	/** The moment meant, or null while the field is empty or incomplete. */
	instant: string | null;
	/** `YYYY-MM-DDTHH:mm` on the clock of `zone`. */
	text: string;
	zone: string;
}

/** A field that shows a stored moment. In UTC until `inZone` puts it on a clock. */
export const storedDraft = (at: DateInput): ZonedDraft => ({
	instant: validDate(at)?.toISOString() ?? null,
	text: toUtcInputValue(at),
	zone: "UTC",
});

/** A field after typing `text` in `zone`; `stored` as in `typedInstant`. */
export const typedDraft = (
	text: string,
	zone: string,
	stored?: DateInput
): ZonedDraft => ({ instant: typedInstant(text, zone, stored), text, zone });

/**
 * The same moment on the clock of `zone`. In its own zone the text stays as
 * typed, so a year typed digit by digit is left alone.
 */
export function inZone(draft: ZonedDraft, zone: string): ZonedDraft {
	if (draft.zone === zone) {
		return draft;
	}
	return {
		...draft,
		text: draft.instant ? toViewerInput(draft.instant, zone) : draft.text,
		zone,
	};
}

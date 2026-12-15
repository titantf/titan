/**
 * Wrapping papers of birthday gifts, as the web draws them. The ids, labels,
 * the default paper and `knownWrap` are the contract's
 * (`@hype/contracts/birthday-gifts`); the drawing is the Designer's
 * GiftWrapArt (gift-wrap-art.tsx, styles in gift-wrap-art.css under
 * `[data-wrap="<id>"]`). React-free.
 */
import {
	BIRTHDAY_WRAP_LABELS,
	BIRTHDAY_WRAPS,
	type BirthdayWrap,
} from "@hype/contracts/birthday-gifts";

/** How long the unwrap plays before the contents show (`--bgift-ms`). */
export const BIRTHDAY_UNWRAP_MS = 1400;

/** The same step with reduced motion: the open box fades in (`bgift-fade`). */
export const BIRTHDAY_UNWRAP_REDUCED_MS = 400;

/** Every paper with its label, in the contract's order. */
export const BIRTHDAY_WRAP_CHOICES: readonly {
	label: string;
	wrap: BirthdayWrap;
}[] = BIRTHDAY_WRAPS.map((wrap) => ({
	label: BIRTHDAY_WRAP_LABELS[wrap],
	wrap,
}));

/** How long the unwrap waits before showing the contents. */
export function unwrapDelay(reducedMotion: boolean): number {
	return reducedMotion ? BIRTHDAY_UNWRAP_REDUCED_MS : BIRTHDAY_UNWRAP_MS;
}

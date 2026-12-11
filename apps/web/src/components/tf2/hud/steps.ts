// The builder's steps, in the order the page shows them; the waiting fills
// lay out the same steps.

export const BUILDER_STEPS = ["Start", "Elements", "Look", "Download"] as const;

export type BuilderStep = (typeof BUILDER_STEPS)[number];

/** A step's number on the page, from 1. */
export function stepNumber(step: BuilderStep): number {
	return BUILDER_STEPS.indexOf(step) + 1;
}

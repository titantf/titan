/**
 * The Item Designer's draft in the tab's storage (use-design-draft.ts).
 * Without React (unit-tested).
 */
import { isDesignerKindId } from "@hype/contracts/workshop-designer";

import { draftKey } from "@/lib/form-draft";

import { type DesignState, INITIAL_DESIGN } from "./designer-state";

const FORM = "item-designer";

/** The design of a visitor, until a sign-in gives it an owner. */
export const GUEST_DESIGN_KEY = `titan:${FORM}:guest`;

/** `part`: "submit" for what the last step asks. */
export const designDraftKey = (userId: string | undefined, part = "") =>
	draftKey(FORM, userId, part);

/**
 * Gives the visitor's design to the account that signed in. It leaves its old
 * place, so it never shows for a second account.
 */
export function handOverDesign(
	storage: () => Pick<Storage, "getItem" | "removeItem" | "setItem">,
	key: string | null
) {
	try {
		const made = storage().getItem(GUEST_DESIGN_KEY);
		if (made !== null && key !== null) {
			storage().setItem(key, made);
			storage().removeItem(GUEST_DESIGN_KEY);
		}
	} catch {
		// Storage full or blocked: the designer still works, only unsaved.
	}
}

/** A kept design on the page again, on the kind the address asks for. */
export const keptDesign = (
	kept: DesignState,
	asked: string | null
): DesignState => ({
	...INITIAL_DESIGN,
	...kept,
	kindId: [asked, kept.kindId].find(isDesignerKindId) ?? INITIAL_DESIGN.kindId,
});

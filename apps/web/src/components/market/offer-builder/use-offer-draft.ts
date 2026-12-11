"use client";

import { useState } from "react";
import type { OfferDraft, Side, SideDraft } from "./offer-draft";
import { EMPTY_DRAFT } from "./offer-draft";

/**
 * Both sides of the offer being built, with one updater per kind of change.
 * `theirs` starts the partner's side (the items of a trade post).
 */
export function useOfferDraft(theirs: readonly string[] = []) {
	const [draft, setDraft] = useState<OfferDraft>(() => ({
		...EMPTY_DRAFT,
		theirs: { ...EMPTY_DRAFT.theirs, items: [...theirs] },
	}));
	const update = (side: Side, change: (s: SideDraft) => Partial<SideDraft>) =>
		setDraft((d) => ({ ...d, [side]: { ...d[side], ...change(d[side]) } }));
	return {
		/** Adds inventory items to a side (after the ones already offered). */
		add: (side: Side, ids: string[]) =>
			update(side, (s) => ({ items: [...s.items, ...ids] })),
		draft,
		remove: (side: Side, id: string) =>
			update(side, (s) => ({ items: s.items.filter((x) => x !== id) })),
		setAmount: (side: Side, kind: "credits" | "gems", value: string) =>
			update(side, () =>
				kind === "credits" ? { credits: value } : { gems: value }
			),
	};
}

"use client";

import { useState } from "react";

import {
	EMPTY_DRAFT,
	type OfferDraft,
	type Side,
	type SideDraft,
	withItems,
} from "./offer-draft";

/**
 * Both sides of the offer being built, with one updater per kind of change.
 * `theirs` starts the partner's side (the items of a trade post), `mine` yours.
 */
export function useOfferDraft(
	theirs: readonly string[] = [],
	mine: readonly string[] = []
) {
	const [draft, setDraft] = useState<OfferDraft>(() => ({
		...EMPTY_DRAFT,
		mine: { ...EMPTY_DRAFT.mine, items: [...mine] },
		theirs: { ...EMPTY_DRAFT.theirs, items: [...theirs] },
	}));
	const update = (side: Side, change: (s: SideDraft) => Partial<SideDraft>) =>
		setDraft((d) => ({ ...d, [side]: { ...d[side], ...change(d[side]) } }));
	return {
		/** Adds inventory items to a side, after the ones already offered, up to the limit. */
		add: (side: Side, ids: string[]) =>
			update(side, (s) => ({ items: withItems(s.items, ids) })),
		draft,
		remove: (side: Side, id: string) =>
			update(side, (s) => ({ items: s.items.filter((x) => x !== id) })),
		setAmount: (side: Side, kind: "credits" | "gems", value: string) =>
			update(side, () =>
				kind === "credits" ? { credits: value } : { gems: value }
			),
	};
}

"use client";

import { useState } from "react";

import { useSessionDraft } from "@/hooks/use-session-draft";

import {
	type Side,
	type SideDraft,
	startOffer,
	withItems,
} from "./offer-draft";

/**
 * The offer being built, with one updater per kind of change. `theirs` starts
 * the partner's side (the items of a trade post), `mine` yours. With a `key`
 * (`draftKey`) a refresh or Back keeps it until `clear`.
 */
export function useOfferDraft(
	key: string | null,
	theirs?: readonly string[],
	mine?: readonly string[]
) {
	const [start] = useState(() => startOffer(theirs, mine));
	const [draft, setDraft, clear] = useSessionDraft(key, start);
	const update = (side: Side, change: (s: SideDraft) => Partial<SideDraft>) =>
		setDraft((d) => ({ ...d, [side]: { ...d[side], ...change(d[side]) } }));
	return {
		/** Adds inventory items to a side, after the ones already offered, up to the limit. */
		add: (side: Side, ids: string[]) =>
			update(side, (s) => ({ items: withItems(s.items, ids) })),
		clear,
		draft,
		remove: (side: Side, id: string) =>
			update(side, (s) => ({ items: s.items.filter((x) => x !== id) })),
		setAmount: (side: Side, kind: "credits" | "gems", value: string) =>
			update(side, () =>
				kind === "credits" ? { credits: value } : { gems: value }
			),
		setAsGift: (asGift: boolean) => setDraft((d) => ({ ...d, asGift })),
		setMessage: (message: string) => setDraft((d) => ({ ...d, message })),
	};
}

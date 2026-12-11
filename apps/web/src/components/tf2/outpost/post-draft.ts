// A trade while it is being written on the slot page: the items picked from
// the trader's backpack, what they want for them, their notes and their Steam
// trade offer link. No React here; the checks are the contract's own.

import type {
	CatalogItem,
	ListingInput,
	OwnedItem,
	Price,
	Quality,
	Want,
	WantInput,
} from "@hype/contracts/tf2-trading";
import {
	listingInputSchema,
	MAX_LISTING_HAVES,
	MAX_LISTING_WANTS,
	specDisplayName,
} from "@hype/contracts/tf2-trading";

export type DraftWant =
	| { item: CatalogItem; kind: "item"; quality: Quality | null }
	| { kind: "currency"; price: Price }
	| { kind: "offers"; text: string };

export interface TradeDraft {
	haves: readonly OwnedItem[];
	note: string;
	tradeOfferUrl: string;
	wants: readonly DraftWant[];
}

export const EMPTY_DRAFT: TradeDraft = {
	haves: [],
	note: "",
	tradeOfferUrl: "",
	wants: [],
};

export const DRAFT_FIELDS = [
	"haves",
	"wants",
	"note",
	"tradeOfferUrl",
] as const;
export type DraftField = (typeof DRAFT_FIELDS)[number];
export type DraftProblems = Partial<Record<DraftField, string>>;

/** Slots a side shows: Outpost's eight, and eight more each time they fill. */
const SLOTS_PER_ROW = 8;
export const SIDE_MAX = { haves: MAX_LISTING_HAVES, wants: MAX_LISTING_WANTS };

export function slotCount(filled: number, max: number): number {
	const rows = Math.floor(filled / SLOTS_PER_ROW) + 1;
	return Math.min(max, rows * SLOTS_PER_ROW);
}

function wantInput(want: DraftWant): WantInput {
	if (want.kind !== "item") {
		return want;
	}
	return {
		kind: "item",
		spec: {
			defindex: want.item.defindex,
			...(want.quality ? { quality: want.quality } : {}),
		},
	};
}

/** A draft's want as the board will show it once posted. */
export function shownWant(want: DraftWant): Want {
	if (want.kind !== "item") {
		return want;
	}
	const spec = {
		defindex: want.item.defindex,
		...(want.quality ? { quality: want.quality } : {}),
	};
	return {
		item: {
			classes: want.item.classes,
			iconUrl: want.item.iconUrl,
			name: specDisplayName(spec, want.item.name),
			spec,
		},
		kind: "item",
	};
}

/** Adds a want; a second price replaces the first, as a trade names one. */
export function withWant(
	wants: readonly DraftWant[],
	want: DraftWant
): readonly DraftWant[] {
	const rest =
		want.kind === "currency"
			? wants.filter((other) => other.kind !== "currency")
			: wants;
	return [...rest, want].slice(0, MAX_LISTING_WANTS);
}

const WORDS: Readonly<Record<DraftField, string>> = {
	haves: "Pick at least one item you have.",
	note: "These notes can't be posted.",
	tradeOfferUrl:
		"Paste your Steam trade offer link, exactly as Steam shows it.",
	wants: "Pick at least one thing you want.",
};

/** The input the board takes, or what is wrong with each part of the draft. */
export function checkDraft(
	draft: TradeDraft
): { input: ListingInput } | { problems: DraftProblems } {
	const checked = listingInputSchema.safeParse({
		haves: draft.haves.map((item) => item.assetId),
		...(draft.note.trim() ? { note: draft.note } : {}),
		tradeOfferUrl: draft.tradeOfferUrl,
		wants: draft.wants.map(wantInput),
	});
	if (checked.success) {
		return { input: checked.data };
	}
	const problems: DraftProblems = {};
	for (const issue of checked.error.issues) {
		const field = DRAFT_FIELDS.find((known) => known === issue.path[0]);
		if (!field || problems[field]) {
			continue;
		}
		// The offer rule says in its own words what it refused.
		problems[field] =
			issue.code === "custom" && field !== "tradeOfferUrl"
				? issue.message
				: WORDS[field];
	}
	return { problems };
}

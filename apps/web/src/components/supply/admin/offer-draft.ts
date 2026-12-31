// The offer form's state and its translation to the API body. Pure, so the
// conversions (dollars to cents, dates on the staff clock, empty = none) are
// testable.
import { dollarsToCents } from "@hype/contracts/money";
import {
	SUPPLY_MIN_DELIVERY_HOURS,
	type SupplyAdminOffer,
	type SupplyLimitPeriod,
} from "@hype/contracts/supply";

import { fromViewerInput, toViewerInput } from "@/lib/utc";
import { viewerZone } from "@/lib/zone";
import { typedInstant } from "@/lib/zoned-input";

export interface OfferLine {
	id: string;
	image: string;
	name: string;
	quality: string;
	quantity: number;
	type?: string | null;
}

export interface OfferDraft {
	currency: "credits" | "gems";
	/** `datetime-local` value, in `zone`. */
	endsAt: string;
	exclusive: boolean;
	hours: string;
	limit: string;
	/** What the per-player limit counts: the whole sale or one UTC day. */
	limitPeriod: SupplyLimitPeriod;
	lines: OfferLine[];
	pitch: string;
	price: string;
	sort: string;
	/** `datetime-local` value, in `zone`. */
	startsAt: string;
	stock: string;
	title: string;
	/** The zone both dates are typed in, fixed while the form is open. */
	zone: string;
}

const WHOLE = /^\d+$/;

/** A whole number typed into a field, or null when empty or not one. */
export const whole = (value: string): number | null =>
	WHOLE.test(value.trim()) ? Number(value.trim()) : null;

/**
 * Why a typed number cannot be used, or null when it is empty or whole. The
 * browser lets "50.0" and "1e3" through: read as empty, they would mean no limit.
 */
const wholeFault = (value: string): string | null =>
	value.trim() && whole(value) === null ? "Enter a whole number." : null;

function priceInput(offer: SupplyAdminOffer | null): string {
	if (!offer) {
		return "";
	}
	return offer.currency === "gems"
		? String(offer.price)
		: (offer.price / 100).toFixed(2);
}

/** The form as it opens: empty for a new offer, filled from `offer` to edit. */
export const draftOf = (
	offer: SupplyAdminOffer | null,
	zone: string = viewerZone()
): OfferDraft => ({
	currency: offer?.currency ?? "credits",
	endsAt: toViewerInput(offer?.endsAt, zone),
	exclusive: offer?.exclusive ?? true,
	// An offer saved before the 1 day floor opens at the floor.
	hours: String(Math.max(SUPPLY_MIN_DELIVERY_HOURS, offer?.deliveryHours ?? 0)),
	limit: offer?.perPlayerLimit ? String(offer.perPlayerLimit) : "",
	limitPeriod: offer?.limitPeriod ?? "offer",
	lines: [],
	pitch: offer?.pitch ?? "",
	price: priceInput(offer),
	sort: String(offer?.sort ?? 0),
	startsAt: toViewerInput(offer?.startsAt, zone),
	stock: "",
	title: offer?.title ?? "",
	zone,
});

/** The price as the API wants it (cents, or whole gems); null when invalid. */
export const priceOf = (draft: OfferDraft): number | null =>
	draft.currency === "gems"
		? whole(draft.price) || null
		: dollarsToCents(draft.price);

/**
 * Body of PATCH /offers/:id (`editing`) or POST /offers. `stored` is the offer
 * the form opened with: only what staff changed is sent, so an old form does
 * not undo what others did since, such as ending the sale.
 */
export function offerBody(
	draft: OfferDraft,
	editing: boolean,
	stored?: SupplyAdminOffer
) {
	const perPlayerLimit = whole(draft.limit);
	const terms = {
		deliveryHours: whole(draft.hours) ?? SUPPLY_MIN_DELIVERY_HOURS,
		endsAt: typedInstant(draft.endsAt, draft.zone, stored?.endsAt),
		exclusive: draft.exclusive,
		// Without a limit there is nothing to count per day.
		limitPeriod: perPlayerLimit ? draft.limitPeriod : ("offer" as const),
		perPlayerLimit,
		pitch: draft.pitch.trim(),
		price: priceOf(draft) ?? 0,
		sort: Number(draft.sort) || 0,
		title: draft.title.trim(),
	};
	const startsAt = typedInstant(draft.startsAt, draft.zone, stored?.startsAt);
	if (editing) {
		const all = startsAt ? { ...terms, startsAt } : terms;
		return stored
			? Object.fromEntries(
					Object.entries(all).filter(
						([key, value]) => stored[key as keyof SupplyAdminOffer] !== value
					)
				)
			: all;
	}
	return {
		...terms,
		currency: draft.currency,
		items: draft.lines.map((l) => ({ itemId: l.id, quantity: l.quantity })),
		startsAt,
		stockTotal: whole(draft.stock),
	};
}

/** The form's own checks, by field id (null = fine). */
export function draftErrors(
	draft: OfferDraft,
	editing: boolean,
	now: number
): Record<
	"ends" | "hours" | "items" | "limit" | "price" | "starts" | "stock",
	string | null
> {
	const starts = fromViewerInput(draft.startsAt, draft.zone);
	const ends = fromViewerInput(draft.endsAt, draft.zone);
	const from = starts ? Date.parse(starts) : now;
	return {
		ends:
			ends && Date.parse(ends) <= from
				? "The sale must end after it starts."
				: null,
		hours: wholeFault(draft.hours),
		items:
			!editing && draft.lines.length === 0 ? "Add at least one item." : null,
		limit: wholeFault(draft.limit),
		price:
			priceOf(draft) === null
				? "Enter a price above zero. Credits take at most 2 decimals, gems none."
				: null,
		// An edit cannot take the date away: left out, the old one would stay.
		starts: editing && !starts ? "Choose when the sale opens." : null,
		stock: wholeFault(draft.stock),
	};
}

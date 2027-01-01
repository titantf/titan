"use client";

// What Titan+ costs now, for a card that only names the price. The card price
// comes from the payment partner, so it is never typed in a text (#6843).
import { useQuery } from "@tanstack/react-query";

import { useIsMinor } from "@/components/age/use-minor";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { cardPrice } from "./format";
import { KEY_PLANS } from "./plus-perks";
import type { PlusPage } from "./types";

/**
 * "$2.39 per month" while this player can pay by card, else "1 TF2 key per
 * month". Null while nothing is loaded: no price is better than a wrong one.
 */
export function plusPrice(
	page: Pick<PlusPage, "cardPlan" | "checkoutAvailable"> | undefined,
	minor: boolean
): string | null {
	if (!page) {
		return null;
	}
	if (page.checkoutAvailable && page.cardPlan && !minor) {
		return cardPrice(page.cardPlan);
	}
	const month = KEY_PLANS.find((plan) => plan.months === 1);
	return month ? `${countLabel(month.keys, "TF2 key")} per month` : null;
}

/** The price now, from the same read as the Titan+ page, after `before`. */
export function PlusPrice({ before }: { before: string }) {
	const minor = useIsMinor();
	const { data } = useQuery({
		queryFn: () => api.get<PlusPage>("/api/commerce/plus"),
		queryKey: ["commerce", "plus"],
	});
	const price = plusPrice(data, minor);
	return price ? `${before}${price}` : null;
}

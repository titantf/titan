// The price of Titan+ by card for the /plus page, read from the Polar product,
// so the page never shows another price than the checkout. Kept in memory: a
// page view waits for Polar once at most, later ones get the last known price
// while it is read again.
import type { createPolarClient } from "@hype/auth/lib/payments";

import { logEvent } from "../../lib/request-log";
import { polarClient } from "./polar-client";

export interface CardPlan {
	/** Before any tax the checkout adds. */
	amountCents: number;
	/** ISO code in capitals. */
	currency: string;
	/** "month", "year", … */
	interval: string;
	intervalCount: number;
}

type PolarProduct = Awaited<
	ReturnType<ReturnType<typeof createPolarClient>["products"]["get"]>
>;

/** What the price is read from; the SDK's product satisfies it. */
type PricedProduct = Pick<
	PolarProduct,
	"isArchived" | "prices" | "recurringInterval" | "recurringIntervalCount"
>;

const FRESH_MS = 10 * 60_000;
const RETRY_MS = 60_000;
const TIMEOUT_MS = 3000;

/** The product's fixed recurring price (US dollars first), or null. */
export function planOf(product: PricedProduct): CardPlan | null {
	if (product.isArchived || !product.recurringInterval) {
		return null;
	}
	const fixed = product.prices.flatMap((entry) =>
		entry.amountType === "fixed" && !entry.isArchived
			? [
					{
						amountCents: entry.priceAmount,
						currency: entry.priceCurrency.toUpperCase(),
					},
				]
			: []
	);
	const chosen = fixed.find((p) => p.currency === "USD") ?? fixed[0];
	return chosen
		? {
				...chosen,
				interval: product.recurringInterval,
				intervalCount: product.recurringIntervalCount ?? 1,
			}
		: null;
}

const readPlan = async (productId: string) =>
	planOf(
		await polarClient().products.get(
			{ id: productId },
			{ timeoutMs: TIMEOUT_MS }
		)
	);

/** A reader with its own memory (one per process below; tests make theirs). */
export function createCardPlanReader(
	read: (productId: string) => Promise<CardPlan | null>,
	now: () => number = Date.now
) {
	let known: CardPlan | null = null;
	let readAgainAt = 0;
	let reading: Promise<void> | null = null;

	const refresh = async (productId: string) => {
		try {
			known = await read(productId);
			readAgainAt = now() + FRESH_MS;
		} catch (error) {
			// The last known price stays; without one the page names no price.
			readAgainAt = now() + RETRY_MS;
			logEvent("warn", { action: "polar.price_unavailable" }, error);
		} finally {
			reading = null;
		}
	};

	return async (productId: string | undefined): Promise<CardPlan | null> => {
		if (!productId) {
			return null;
		}
		if (now() >= readAgainAt) {
			reading ??= refresh(productId);
			if (!known) {
				await reading;
			}
		}
		return known;
	};
}

/** GET /commerce/plus `cardPlan`: null while card payments are off. */
export const cardPlan = createCardPlanReader(readPlan);

"use client";

import type { CheckoutResponse, CheckoutSlug } from "@hype/contracts/commerce";
import { api } from "@/lib/api-client";

import { toastError } from "./use-api-error";

export type PolarSlug = CheckoutSlug;

/**
 * Start a card checkout. The API server creates it at Polar (product, price,
 * no discount codes or trials) and returns the hosted checkout URL.
 */
export async function startCheckout(
	slug: CheckoutSlug,
	options: { recipientId?: string } = {}
): Promise<void> {
	try {
		const { url } = await api.post<CheckoutResponse>("/api/commerce/checkout", {
			recipientId: options.recipientId ?? null,
			slug,
		});
		window.location.assign(url);
	} catch (error) {
		toastError(error, "Could not start the checkout");
	}
}

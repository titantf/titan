"use client";

import type { CheckoutResponse, CheckoutSlug } from "@hype/contracts/commerce";
import { useEffect, useState } from "react";
import {
	isAdultGateClosed,
	withAdultCheck,
} from "@/components/age/adult-check";
import { api } from "@/lib/api-client";

import { leaveForPayment } from "./leave-for-payment";
import { toastError } from "./use-api-error";

export type PolarSlug = CheckoutSlug;

/**
 * Start a card checkout. The API server creates it at Polar (product, price,
 * no discount codes or trials) and returns the hosted checkout URL. True when
 * the browser is on its way there; `onStayed` runs when this page is still
 * here some seconds later.
 */
async function startCheckout(
	slug: CheckoutSlug,
	onStayed: () => void,
	options: { recipientId?: string } = {}
): Promise<boolean> {
	try {
		// Card payments are 18+: asks once when the account has no 18+ answer.
		const { url } = await withAdultCheck(
			() =>
				api.post<CheckoutResponse>("/api/commerce/checkout", {
					recipientId: options.recipientId ?? null,
					slug,
				}),
			slug === "titan-plus" ? "plus" : "checkout"
		);
		leaveForPayment(url, onStayed);
		return true;
	} catch (error) {
		if (!isAdultGateClosed(error)) {
			toastError(error, "Could not start the checkout");
		}
		return false;
	}
}

/**
 * A button that opens the payment page. `pending` from the press until the
 * browser has left, so the page never looks as if nothing happened (#1533).
 * In the launcher the page stays, and the button can be pressed again (#6159).
 */
export function useCheckout() {
	const [pending, setPending] = useState(false);
	useEffect(() => {
		// Back from the payment page, the browser may show this page as it was.
		const back = (event: PageTransitionEvent) => {
			if (event.persisted) {
				setPending(false);
			}
		};
		window.addEventListener("pageshow", back);
		return () => window.removeEventListener("pageshow", back);
	}, []);
	const start = async (
		slug: CheckoutSlug,
		options?: { recipientId?: string }
	) => {
		setPending(true);
		if (!(await startCheckout(slug, () => setPending(false), options))) {
			setPending(false);
		}
	};
	return { pending, start };
}

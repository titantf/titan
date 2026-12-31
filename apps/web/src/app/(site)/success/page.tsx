import type { CheckoutStatus } from "@hype/contracts/commerce";
import type { Metadata } from "next";

import { PageContainer } from "@/components/site/page-header";
import { apiGetOrNull } from "@/lib/api";
import { sectionImage } from "@/lib/og/sections";
import { privateMetadata } from "@/lib/seo";
import { CheckoutResult } from "./checkout-result";

export const metadata: Metadata = privateMetadata({
	description:
		"What became of your payment on titan.tf and what you got for it.",
	image: sectionImage("shop"),
	path: "/success",
	title: "Your payment",
});

/**
 * Polar checkout return page (POLAR_SUCCESS_URL). The purchase is delivered
 * by webhook, so the page reads where this checkout stands.
 */
export default async function SuccessPage({
	searchParams,
}: {
	searchParams: Promise<{ checkout_id?: string | string[] }>;
}) {
	const { checkout_id: reference } = await searchParams;
	const checkoutId = Array.isArray(reference) ? reference[0] : reference;
	// Signed out, not this player's or the API is down: the page asks again.
	const initial = checkoutId
		? await apiGetOrNull<CheckoutStatus>(
				`/api/commerce/checkouts/${encodeURIComponent(checkoutId)}`
			).catch(() => null)
		: null;
	return (
		<PageContainer className="max-w-2xl">
			<CheckoutResult checkoutId={checkoutId} initial={initial} />
		</PageContainer>
	);
}

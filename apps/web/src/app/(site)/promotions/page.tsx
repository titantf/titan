import type { Metadata } from "next";

import { PromotionsView } from "@/components/commerce/promotions-view";
import { RequireSignIn } from "@/components/commerce/require-sign-in";
import { NOINDEX } from "@/lib/seo";

export const metadata: Metadata = {
	...NOINDEX,
	description: "Receive rewards from using a promo code.",
	title: "Promotions",
};

export default function PromotionsPage() {
	return (
		<RequireSignIn
			callbackURL="/promotions"
			description="Sign in with Steam to use a promo code."
			title="Promotions"
		>
			<PromotionsView />
		</RequireSignIn>
	);
}

import type { Metadata } from "next";

import { PromotionsView } from "@/components/commerce/promotions-view";
import { RequireSignIn } from "@/components/commerce/require-sign-in";
import { NOINDEX, pageMetadata } from "@/lib/seo";

export const metadata: Metadata = {
	...pageMetadata({
		description: "Type in a promo code and get its reward on Titan.",
		path: "/promotions",
		title: "Promotions",
	}),
	...NOINDEX,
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

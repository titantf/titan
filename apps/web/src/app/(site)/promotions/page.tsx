import type { Metadata } from "next";

import { PromotionsView } from "@/components/commerce/promotions-view";
import { RequireSignIn } from "@/components/commerce/require-sign-in";

export const metadata: Metadata = {
	description: "Receive rewards from using a promo code.",
	title: "Promotions",
};

export default function PromotionsPage() {
	return (
		<RequireSignIn callbackURL="/promotions" title="Promotions">
			<PromotionsView />
		</RequireSignIn>
	);
}

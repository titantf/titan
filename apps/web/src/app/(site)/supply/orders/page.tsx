import type { Metadata } from "next";

import { PurchasesNav } from "@/components/commerce/purchases-nav";
import { RequireSignIn } from "@/components/commerce/require-sign-in";
import { SupplyOrdersView } from "@/components/supply/supply-orders-view";
import { privateMetadata } from "@/lib/seo";

export const metadata: Metadata = privateMetadata({
	description:
		"Your orders from the Titan Supply Store and how far each of them is.",
	path: "/supply/orders",
	title: "Supply orders",
});

export default function SupplyOrdersPage() {
	return (
		<RequireSignIn
			callbackURL="/supply/orders"
			description="Sign in with Steam to see your Supply Store orders."
			nav={<PurchasesNav />}
			title="Supply orders"
		>
			<SupplyOrdersView />
		</RequireSignIn>
	);
}

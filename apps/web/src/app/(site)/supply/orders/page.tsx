import type { Metadata } from "next";

import { RequireSignIn } from "@/components/commerce/require-sign-in";
import { SupplyOrdersView } from "@/components/supply/supply-orders-view";

export const metadata: Metadata = { title: "Supply orders" };

export default function SupplyOrdersPage() {
	return (
		<RequireSignIn callbackURL="/supply/orders" title="Supply orders">
			<SupplyOrdersView />
		</RequireSignIn>
	);
}

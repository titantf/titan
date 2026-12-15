import type { Metadata } from "next";

import { BillingView } from "@/components/commerce/billing-view";
import { PurchasesNav } from "@/components/commerce/purchases-nav";
import { RequireSignIn } from "@/components/commerce/require-sign-in";
import type { BillingHistory } from "@/components/commerce/types";
import { apiGetOrNull } from "@/lib/api";

export const metadata: Metadata = { title: "Billing" };

export default async function BillingPage() {
	const initial = await apiGetOrNull<BillingHistory>(
		"/api/commerce/billing"
	).catch(() => null);
	return (
		<RequireSignIn
			callbackURL="/billing"
			nav={<PurchasesNav />}
			title="Billing"
		>
			<BillingView initial={initial} />
		</RequireSignIn>
	);
}

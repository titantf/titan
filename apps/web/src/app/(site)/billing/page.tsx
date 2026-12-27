import type { Metadata } from "next";

import { BillingView } from "@/components/commerce/billing-view";
import { PurchasesNav } from "@/components/commerce/purchases-nav";
import { RequireSignIn } from "@/components/commerce/require-sign-in";
import type { BillingHistory } from "@/components/commerce/types";
import { apiGetOrNull } from "@/lib/api";
import { NOINDEX } from "@/lib/seo";

export const metadata: Metadata = { ...NOINDEX, title: "Billing" };

export default async function BillingPage() {
	const initial = await apiGetOrNull<BillingHistory>(
		"/api/commerce/billing"
	).catch(() => null);
	return (
		<RequireSignIn
			callbackURL="/billing"
			description="Sign in with Steam to see your payments and receipts."
			nav={<PurchasesNav />}
			title="Billing"
		>
			<BillingView initial={initial} />
		</RequireSignIn>
	);
}

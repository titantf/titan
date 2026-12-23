import type { Metadata } from "next";

import { ExchangeView } from "@/components/commerce/exchange-view";
import { RequireSignIn } from "@/components/commerce/require-sign-in";
import { CurrencyWallet } from "@/components/commerce/wallet/currency-wallet";
import { BankMerchant } from "@/components/merchants/merchants";
import { listHref, type PageSearchParams, paramOf } from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Your credits, gems and lucky coins in one place: convert gems, buy more, send to a friend and see where it all came from.",
	path: "/bank",
	title: "Bank",
});

/** `?tab=trade&want=plus` opens a tab; it survives the sign-in. */
export default async function BankPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	const params = await searchParams;
	return (
		<>
			<BankMerchant />
			<RequireSignIn
				callbackURL={listHref("/bank", {
					tab: paramOf(params, "tab"),
					want: paramOf(params, "want"),
				})}
				preview={<CurrencyWallet className="mb-6 max-w-md" />}
				title="Bank"
			>
				<ExchangeView />
			</RequireSignIn>
		</>
	);
}

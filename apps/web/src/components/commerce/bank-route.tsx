import { ExchangeView } from "@/components/commerce/exchange-view";
import { RequireSignIn } from "@/components/commerce/require-sign-in";
import { CurrencyWallet } from "@/components/commerce/wallet/currency-wallet";
import { BankMerchant } from "@/components/merchants/merchants";
import { BANK_PAGES, type BankTab } from "@/config/bank-pages";
import { listHref, type PageSearchParams, paramOf } from "@/lib/search-query";

/**
 * The Bank's own pages. The page and the exchange an address asks for
 * (`?pay=keys&get=plus`), with what it is for, survive the sign-in.
 */
export async function BankRoute({
	searchParams,
	tab,
}: {
	searchParams: Promise<PageSearchParams>;
	tab: BankTab;
}) {
	const params = await searchParams;
	return (
		<>
			<BankMerchant />
			<RequireSignIn
				callbackURL={listHref(BANK_PAGES[tab].path, {
					back: paramOf(params, "back"),
					get: paramOf(params, "get"),
					need: paramOf(params, "need"),
					pay: paramOf(params, "pay"),
				})}
				description={BANK_PAGES[tab].description}
				preview={<CurrencyWallet className="mb-6 max-w-md" />}
				title={BANK_PAGES[tab].title}
			>
				<ExchangeView tab={tab} />
			</RequireSignIn>
		</>
	);
}

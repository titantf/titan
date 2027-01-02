import {
	LedgerCsvButton,
	LedgerCsvStatus,
} from "@/components/commerce/exchange/ledger-csv";
import { LedgerRoute } from "@/components/commerce/exchange/ledger-route";
import { WalletLedger } from "@/components/commerce/exchange/wallet-ledger";
import { LEDGER_PAGES } from "@/config/ledger-pages";
import type { PageSearchParams } from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({ ...LEDGER_PAGES.wallet, noindex: true });

export default function WalletHistoryPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	return (
		<LedgerRoute
			csv={{ button: <LedgerCsvButton />, status: <LedgerCsvStatus /> }}
			searchParams={searchParams}
			view="wallet"
		>
			<WalletLedger />
		</LedgerRoute>
	);
}

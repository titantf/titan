import { ItemLedger } from "@/components/commerce/exchange/item-ledger";
import { LedgerRoute } from "@/components/commerce/exchange/ledger-route";
import { LEDGER_PAGES } from "@/config/ledger-pages";
import type { PageSearchParams } from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({ ...LEDGER_PAGES.items, noindex: true });

export default function ItemHistoryPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	return (
		<LedgerRoute searchParams={searchParams} view="items">
			<ItemLedger />
		</LedgerRoute>
	);
}

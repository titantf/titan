import type { Metadata } from "next";

import { ItemLedger } from "@/components/commerce/exchange/item-ledger";
import { PlayerLedgerRoute } from "@/components/commerce/player-ledger-route";
import type { PageSearchParams } from "@/lib/search-query";

export const metadata: Metadata = { title: "Player item ledger" };

export default function AdminPlayerItemLedgerPage(props: {
	params: Promise<{ userId: string }>;
	searchParams: Promise<PageSearchParams>;
}) {
	return (
		<PlayerLedgerRoute {...props} view="items">
			<ItemLedger />
		</PlayerLedgerRoute>
	);
}

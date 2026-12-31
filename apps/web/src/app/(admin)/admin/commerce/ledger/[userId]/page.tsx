import type { Metadata } from "next";

import { WalletLedger } from "@/components/commerce/exchange/wallet-ledger";
import { PlayerLedgerRoute } from "@/components/commerce/player-ledger-route";
import type { PageSearchParams } from "@/lib/search-query";

export const metadata: Metadata = { title: "Player ledger" };

export default function AdminPlayerLedgerPage(props: {
	params: Promise<{ userId: string }>;
	searchParams: Promise<PageSearchParams>;
}) {
	return (
		<PlayerLedgerRoute {...props} view="wallet">
			<WalletLedger />
		</PlayerLedgerRoute>
	);
}

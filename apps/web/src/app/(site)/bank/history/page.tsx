import { Button } from "@hype/ui/components/button";
import type { Metadata } from "next";
import Link from "next/link";

import { HistoryView } from "@/components/commerce/exchange/history-view";
import { RequireSignIn } from "@/components/commerce/require-sign-in";
import { CurrencyWallet } from "@/components/commerce/wallet/currency-wallet";

export const metadata: Metadata = {
	description:
		"Every change to your XP, credits, gems and lucky coins, and every item you got or gave away.",
	title: "Ledger",
};

type Params = Record<string, string | string[] | undefined>;

const one = (value: string | string[] | undefined) =>
	typeof value === "string" ? value : undefined;

/**
 * /bank/history?view&currency&kind&from&to: the signed-in player's own
 * ledger, under their leather wallet (#968).
 */
export default async function WalletHistoryPage({
	searchParams,
}: {
	searchParams: Promise<Params>;
}) {
	const params = await searchParams;
	return (
		<RequireSignIn
			callbackURL="/bank/history"
			preview={<CurrencyWallet className="mb-6 max-w-md" />}
			title="Ledger"
		>
			<HistoryView
				actions={
					<>
						<Button
							nativeButton={false}
							render={<Link href="/bank" />}
							variant="outline"
						>
							Bank
						</Button>
						<Button
							nativeButton={false}
							render={<Link href="/bank/tickets" />}
							variant="outline"
						>
							Reward tickets
						</Button>
					</>
				}
				description="Every change to your XP, credits, gems and lucky coins, and every item you got or gave away, newest first. Other players cannot see it."
				initial={{
					currency: one(params.currency),
					from: one(params.from),
					kind: one(params.kind),
					to: one(params.to),
					view: one(params.view),
				}}
				notice={<CurrencyWallet className="mb-6 max-w-md" />}
				scope={{
					api: "/api/commerce/ledger",
					empty:
						"XP, rewards, purchases, market sales, trades and conversions are listed here as they happen.",
					emptyItems:
						"Items you unbox, buy, trade, sell or win are listed here as they happen.",
					page: "/bank/history",
				}}
				title="Ledger"
			/>
		</RequireSignIn>
	);
}

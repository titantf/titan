import { Button } from "@hype/ui/components/button";
import type { Metadata } from "next";
import Link from "next/link";

import { HistoryView } from "@/components/commerce/exchange/history-view";
import { RequireSignIn } from "@/components/commerce/require-sign-in";

export const metadata: Metadata = {
	description:
		"Every change to your XP, credits, gems, lucky coins and daily tokens, and every item you got or gave away.",
	title: "Ledger",
};

type Params = Record<string, string | string[] | undefined>;

const one = (value: string | string[] | undefined) =>
	typeof value === "string" ? value : undefined;

/** /gems/history?view&currency&kind&from&to: the signed-in player's own ledger. */
export default async function WalletHistoryPage({
	searchParams,
}: {
	searchParams: Promise<Params>;
}) {
	const params = await searchParams;
	return (
		<RequireSignIn callbackURL="/gems/history" title="Ledger">
			<HistoryView
				actions={
					<>
						<Button
							nativeButton={false}
							render={<Link href="/gems" />}
							variant="outline"
						>
							Exchange
						</Button>
						<Button
							nativeButton={false}
							render={<Link href="/gems/tickets" />}
							variant="outline"
						>
							Tickets
						</Button>
					</>
				}
				description="Every change to your XP, credits, gems, lucky coins and daily tokens, and every item you got or gave away, newest first. Other players cannot see it."
				initial={{
					currency: one(params.currency),
					from: one(params.from),
					kind: one(params.kind),
					to: one(params.to),
					view: one(params.view),
				}}
				scope={{
					api: "/api/commerce/ledger",
					empty:
						"XP, rewards, purchases, market sales, trades and conversions are listed here as they happen.",
					emptyItems:
						"Items you unbox, buy, trade, sell or win are listed here as they happen.",
					page: "/gems/history",
				}}
				title="Ledger"
			/>
		</RequireSignIn>
	);
}

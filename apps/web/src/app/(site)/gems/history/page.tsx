import type { Metadata } from "next";

import { HistoryView } from "@/components/commerce/exchange/history-view";
import { RequireSignIn } from "@/components/commerce/require-sign-in";

export const metadata: Metadata = {
	description:
		"Every change to your credits, gems, lucky coins and daily tokens.",
	title: "Wallet history",
};

type Params = Record<string, string | string[] | undefined>;

const one = (value: string | string[] | undefined) =>
	typeof value === "string" ? value : undefined;

/** /gems/history?currency&kind&from&to: the signed-in player's own ledger. */
export default async function WalletHistoryPage({
	searchParams,
}: {
	searchParams: Promise<Params>;
}) {
	const params = await searchParams;
	return (
		<RequireSignIn callbackURL="/gems/history" title="Wallet history">
			<HistoryView
				initial={{
					currency: one(params.currency),
					from: one(params.from),
					kind: one(params.kind),
					to: one(params.to),
				}}
			/>
		</RequireSignIn>
	);
}

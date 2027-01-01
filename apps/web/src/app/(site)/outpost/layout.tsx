import type { ReactNode } from "react";

import { MarketMerchant } from "@/components/merchants/merchants";
import { PageContainer } from "@/components/site/page-header";
import { FirstTrades } from "@/components/tf2/outpost/first-trades";
import { Outpost } from "@/components/tf2/outpost/outpost";
import { readFirstTrades } from "@/components/tf2/outpost/read-first-trades";

/**
 * The Outpost (#1637): one view over every address under /outpost. It lives
 * in the layout, so moving between the open trades, your own, one trade and
 * the form keeps what is loaded; the pages below only bring their titles. The
 * open trades are read here, so the first HTML has them (#1459).
 */
export default async function OutpostLayout({
	children,
}: {
	children: ReactNode;
}) {
	const first = await readFirstTrades();
	return (
		<>
			<MarketMerchant />
			<PageContainer>
				<FirstTrades {...first}>
					<Outpost />
				</FirstTrades>
			</PageContainer>
			{children}
		</>
	);
}

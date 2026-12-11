import type { Metadata } from "next";
import { CasinoSubNav } from "@/components/casino/casino-nav";
import { CoinflipHistory } from "@/components/coinflip/coinflip-history";
import { COINFLIP_LINKS } from "@/components/coinflip/nav";
import type { CoinflipSummary, CursorPage } from "@/components/coinflip/types";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetOrNull } from "@/lib/api";

export const metadata: Metadata = { title: "Coinflip history" };

export default async function CoinflipHistoryPage() {
	const initial = await apiGetOrNull<CursorPage<CoinflipSummary>>(
		"/api/coinflip/coinflips/history"
	).catch(() => null);
	return (
		<PageContainer className="space-y-4">
			<PageHeader
				description="Every finished coinflip with its verifiable hash."
				title="Coinflip history"
			/>
			<CasinoSubNav links={COINFLIP_LINKS} />
			<CoinflipHistory initial={initial} />
		</PageContainer>
	);
}

import type { Metadata } from "next";
import { CasinoSubNav } from "@/components/casino/casino-nav";
import { JackpotHistory } from "@/components/coinflip/jackpot-history";
import { JACKPOT_LINKS } from "@/components/coinflip/nav";
import type { CursorPage, JackpotRound } from "@/components/coinflip/types";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetOrNull } from "@/lib/api";

export const metadata: Metadata = { title: "Super Jackpot history" };

export default async function JackpotHistoryPage() {
	const initial = await apiGetOrNull<CursorPage<JackpotRound>>(
		"/api/coinflip/jackpot/history"
	).catch(() => null);
	return (
		<PageContainer className="space-y-4">
			<PageHeader
				description="Every finished Super Jackpot round, its winner and all deposits."
				title="Super Jackpot history"
			/>
			<CasinoSubNav links={JACKPOT_LINKS} />
			<JackpotHistory initial={initial} />
		</PageContainer>
	);
}

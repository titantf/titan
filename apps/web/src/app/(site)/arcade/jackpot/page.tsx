import type { Metadata, Route } from "next";
import { redirect } from "next/navigation";
import { CasinoSubNav } from "@/components/casino/casino-nav";
import { JackpotView } from "@/components/coinflip/jackpot-view";
import { JACKPOT_LINKS } from "@/components/coinflip/nav";
import type { JackpotCurrent } from "@/components/coinflip/types";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetOrNull } from "@/lib/api";

export const metadata: Metadata = { title: "Super Jackpot" };

const HASH = /^[a-f0-9]{64}$/iu;

export default async function JackpotPage({
	searchParams,
}: {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	// Legacy deep links: superjackpot?history, ?fair=<hash>.
	const params = await searchParams;
	if (params.history !== undefined) {
		redirect("/arcade/jackpot/history" as Route);
	}
	if (typeof params.fair === "string" && HASH.test(params.fair)) {
		redirect(`/arcade/jackpot/fair?hash=${params.fair}` as Route);
	}
	const current = await apiGetOrNull<JackpotCurrent>(
		"/api/coinflip/jackpot/current"
	).catch(() => null);
	return (
		<PageContainer className="space-y-4">
			<PageHeader
				description="Deposit items from your inventory; the more value you put in, the higher your chance. Drawn every half hour once 2 players joined, or instantly at 500 items."
				title="Super Jackpot"
			/>
			<CasinoSubNav links={JACKPOT_LINKS} />
			<JackpotView initial={current} />
		</PageContainer>
	);
}

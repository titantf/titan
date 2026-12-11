import type { Metadata, Route } from "next";
import { redirect } from "next/navigation";
import { CasinoSubNav } from "@/components/casino/casino-nav";
import { CoinflipLobbyView } from "@/components/coinflip/coinflip-lobby";
import { COINFLIP_LINKS } from "@/components/coinflip/nav";
import type { CoinflipLobby } from "@/components/coinflip/types";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetOrNull } from "@/lib/api";
import type { PageSearchParams } from "@/lib/search-query";
import { searchQueryOf } from "@/lib/search-query";

export const metadata: Metadata = { title: "Coinflips" };

const HASH = /^[a-f0-9]{64}$/iu;

export default async function CoinflipsPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	// Legacy deep links: coinflips?id=N, ?history, ?fair=<hash>.
	const params = await searchParams;
	const id = Number(params.id);
	if (Number.isSafeInteger(id) && id > 0) {
		redirect(`/arcade/coinflips/${id}` as Route);
	}
	if (params.history !== undefined) {
		redirect("/arcade/coinflips/history" as Route);
	}
	if (typeof params.fair === "string" && HASH.test(params.fair)) {
		redirect(`/arcade/coinflips/fair?hash=${params.fair}` as Route);
	}
	const lobby = await apiGetOrNull<CoinflipLobby>(
		"/api/coinflip/coinflips"
	).catch(() => null);
	return (
		<PageContainer className="space-y-4">
			<PageHeader
				description="Wager items from your inventory 1v1 on red or blue. Provably fair; the winner takes the pot to their inventory, minus a 10% house cut item that goes to the lottery."
				title="Coinflips"
			/>
			<CasinoSubNav links={COINFLIP_LINKS} />
			<CoinflipLobbyView initial={lobby} query={searchQueryOf(params)} />
		</PageContainer>
	);
}

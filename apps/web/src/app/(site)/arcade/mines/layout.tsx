import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { ChanceGames } from "@/components/age/chance-games";
import { CasinoSubNav } from "@/components/casino/casino-nav";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { getFeatureFlags } from "@/lib/feature-flags";

export default async function MinesLayout({
	children,
}: {
	children: ReactNode;
}) {
	const { mines } = await getFeatureFlags();
	if (!mines) {
		notFound();
	}
	return (
		<ChanceGames>
			<PageContainer className="space-y-4">
				<PageHeader
					description="Find the gems on a board of 25 tiles and cash out before you hit a mine."
					title="Mines"
				/>
				<CasinoSubNav
					links={[
						{ href: "/arcade/mines", label: "Play" },
						{ href: "/arcade/mines/history", label: "History" },
						{ href: "/arcade/mines/fair", label: "Provably fair" },
					]}
				/>
				{children}
			</PageContainer>
		</ChanceGames>
	);
}

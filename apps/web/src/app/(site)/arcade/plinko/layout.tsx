import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { ChanceGames } from "@/components/age/chance-games";
import { CasinoSubNav } from "@/components/casino/casino-nav";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { getFeatureFlags } from "@/lib/feature-flags";

export default async function PlinkoLayout({
	children,
}: {
	children: ReactNode;
}) {
	const { plinko } = await getFeatureFlags();
	if (!plinko) {
		notFound();
	}
	return (
		<ChanceGames>
			<PageContainer className="space-y-4">
				<PageHeader
					description="Drop a ball through the pegs. The slot it falls into pays."
					title="Plinko"
				/>
				<CasinoSubNav
					links={[
						{ href: "/arcade/plinko", label: "Play" },
						{ href: "/arcade/plinko/history", label: "History" },
						{ href: "/arcade/plinko/fair", label: "Provably fair" },
					]}
				/>
				{children}
			</PageContainer>
		</ChanceGames>
	);
}

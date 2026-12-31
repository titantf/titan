import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { ChanceGames } from "@/components/age/chance-games";
import { CasinoSubNav } from "@/components/casino/casino-nav";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { getFeatureFlags } from "@/lib/feature-flags";

export default async function RhythmLayout({
	children,
}: {
	children: ReactNode;
}) {
	const { rhythm } = await getFeatureFlags();
	if (!rhythm) {
		notFound();
	}
	return (
		<ChanceGames note={false}>
			<PageContainer className="space-y-4">
				<PageHeader
					description="Four lanes, 40 seconds. The better your timing, the more you get back."
					title="Hold the Beat"
				/>
				<CasinoSubNav
					links={[
						{ href: "/arcade/rhythm", label: "Play" },
						{ href: "/arcade/rhythm/history", label: "History" },
					]}
				/>
				{children}
			</PageContainer>
		</ChanceGames>
	);
}

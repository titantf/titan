import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { ChanceGames } from "@/components/age/chance-games";
import { CasinoSubNav } from "@/components/casino/casino-nav";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { getFeatureFlags } from "@/lib/feature-flags";

export default async function SlideLayout({
	children,
}: {
	children: ReactNode;
}) {
	const { slide } = await getFeatureFlags();
	if (!slide) {
		notFound();
	}
	return (
		<ChanceGames>
			<PageContainer className="space-y-4">
				<PageHeader
					description="Pick a target and start the reel. You win when it gets that far."
					title="Slide"
				/>
				<CasinoSubNav
					links={[
						{ href: "/arcade/slide", label: "Play" },
						{ href: "/arcade/slide/history", label: "History" },
						{ href: "/arcade/slide/fair", label: "Provably fair" },
					]}
				/>
				{children}
			</PageContainer>
		</ChanceGames>
	);
}

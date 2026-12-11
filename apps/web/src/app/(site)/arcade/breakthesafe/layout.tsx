import type { ReactNode } from "react";

import { CasinoSubNav } from "@/components/casino/casino-nav";
import { PageContainer, PageHeader } from "@/components/site/page-header";

export default function BreakTheSafeLayout({
	children,
}: {
	children: ReactNode;
}) {
	return (
		<PageContainer className="space-y-4">
			<PageHeader
				description="Guess the 4-digit PIN with lucky coins. The opener takes the whole pot."
				title="Break the Safe"
			/>
			<CasinoSubNav
				links={[
					{ href: "/arcade/breakthesafe", label: "Play" },
					{ href: "/arcade/breakthesafe/history", label: "History" },
					{ href: "/arcade/breakthesafe/fair", label: "Provably fair" },
				]}
			/>
			{children}
		</PageContainer>
	);
}

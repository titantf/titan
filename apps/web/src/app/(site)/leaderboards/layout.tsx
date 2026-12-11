import type { ReactNode } from "react";
import { Suspense } from "react";

import { PageContainer } from "@/components/site/page-header";
import { LeaderboardTabs } from "@/components/stats/leaderboard-tabs";

export default function LeaderboardsLayout({
	children,
}: {
	children: ReactNode;
}) {
	return (
		<PageContainer className="max-w-7xl">
			{/* Same height as the tabs, so the page does not jump when they arrive. */}
			<Suspense fallback={<div className="mb-4 h-9" />}>
				<LeaderboardTabs />
			</Suspense>
			{children}
		</PageContainer>
	);
}

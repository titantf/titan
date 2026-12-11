import type { StatisticsSnapshot } from "@hype/contracts/stats";
import type { Metadata } from "next";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { formatDateTime } from "@/components/stats/format";
import type { ItemCount } from "@/components/stats/item-counter";
import { ItemCounter } from "@/components/stats/item-counter";
import { RefreshStatisticsButton } from "@/components/stats/refresh-button";
import { StatisticsDashboard } from "@/components/stats/statistics-dashboard";
import { apiGetPublicForPage, apiGetPublicOrNull } from "@/lib/api";

export const metadata: Metadata = {
	description: "Community, game, server and player statistics.",
	title: "Statistics",
};

export default async function StatsPage() {
	const [snapshot, itemCount] = await Promise.all([
		apiGetPublicForPage<StatisticsSnapshot>("/api/stats/statistics"),
		// The counter is a bonus: the page still renders when it fails.
		apiGetPublicOrNull<ItemCount>("/api/stats/items").catch(() => null),
	]);
	return (
		<PageContainer className="max-w-7xl">
			<PageHeader
				actions={<RefreshStatisticsButton />}
				description={`Updated ${formatDateTime(snapshot.generatedAt)} · regenerated daily at 00:10 UTC. Days and hours are grouped in ${snapshot.timeZone}.`}
				title="Statistics"
			/>
			<ItemCounter className="mb-6" initial={itemCount} />
			<StatisticsDashboard data={snapshot.data} />
		</PageContainer>
	);
}

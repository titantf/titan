import type { StatisticsSnapshot } from "@hype/contracts/stats";
import type { Metadata } from "next";
import { AdSlot } from "@/components/ads/ad-slot";
import { ViewerDate } from "@/components/core/viewer-date";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { type ItemCount, ItemCounter } from "@/components/stats/item-counter";
import { RefreshStatisticsButton } from "@/components/stats/refresh-button";
import { StatisticsDashboard } from "@/components/stats/statistics-dashboard";
import { apiGetPublicForPage, apiGetPublicOrNull } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Titan in numbers: unique players and countries, hours played, kills, XP, gems and items, new and returning TF2 players, forum and post activity, updated daily.",
	path: "/stats",
	title: "Statistics",
});

export default async function StatsPage() {
	const [snapshot, itemCount] = await Promise.all([
		apiGetPublicForPage<StatisticsSnapshot>("/api/stats/statistics"),
		// The counter is a bonus: the page still renders when it fails.
		apiGetPublicOrNull<ItemCount>("/api/stats/items").catch(() => null),
	]);
	return (
		<PageContainer className="max-w-7xl">
			<JsonLd data={breadcrumbList([{ name: "Statistics", path: "/stats" }])} />
			<PageHeader
				actions={<RefreshStatisticsButton />}
				description={
					<>
						Updated <ViewerDate at={snapshot.generatedAt} format="time" /> ·
						regenerated daily at 00:10 UTC. Days and hours are grouped in{" "}
						{snapshot.timeZone}.
					</>
				}
				title="Statistics"
			/>
			<ItemCounter className="mb-6" initial={itemCount} />
			<StatisticsDashboard data={snapshot.data} />
			<AdSlot />
		</PageContainer>
	);
}

import type { StatisticsSnapshot } from "@hype/contracts/stats";
import { AdSlot } from "@/components/ads/ad-slot";
import { ViewerDate } from "@/components/core/viewer-date";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { type ItemCount, ItemCounter } from "@/components/stats/item-counter";
import { RefreshStatisticsButton } from "@/components/stats/refresh-button";
import { StatisticsDashboard } from "@/components/stats/statistics-dashboard";
import { STATS_PAGES, type StatsTab } from "@/config/stats-pages";
import { apiGetPublicForPage, apiGetPublicOrNull } from "@/lib/api";

/**
 * Statistics, for the page of each of its tabs (config/stats-pages.ts): the
 * dashboard opens the tab of the address.
 */
export async function StatisticsPage({ tab }: { tab: StatsTab }) {
	const [snapshot, itemCount] = await Promise.all([
		apiGetPublicForPage<StatisticsSnapshot>("/api/stats/statistics"),
		// The counter is a bonus: the page still renders when it fails.
		apiGetPublicOrNull<ItemCount>("/api/stats/items").catch(() => null),
	]);
	return (
		<PageContainer className="max-w-7xl">
			<JsonLd
				data={breadcrumbList(
					(tab === "overview" ? [tab] : (["overview", tab] as const)).map(
						(page) => ({
							name:
								page === "overview" ? "Statistics" : STATS_PAGES[page].label,
							path: STATS_PAGES[page].path,
						})
					)
				)}
			/>
			<PageHeader
				actions={<RefreshStatisticsButton />}
				description={
					<>
						Updated <ViewerDate at={snapshot.generatedAt} format="time" /> ·
						regenerated daily at 00:14 UTC. Days and hours are grouped in{" "}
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

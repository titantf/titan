import { StatisticsPage } from "@/components/stats/statistics-page";
import { statsSeo } from "@/config/stats-pages";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata(statsSeo("servers"));

export default function StatsServersPage() {
	return <StatisticsPage tab="servers" />;
}

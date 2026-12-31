import { StatisticsPage } from "@/components/stats/statistics-page";
import { statsSeo } from "@/config/stats-pages";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata(statsSeo("players"));

export default function StatsPlayersPage() {
	return <StatisticsPage tab="players" />;
}

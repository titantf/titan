import { StatisticsPage } from "@/components/stats/statistics-page";
import { statsSeo } from "@/config/stats-pages";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata(statsSeo("games"));

export default function StatsGamesPage() {
	return <StatisticsPage tab="games" />;
}

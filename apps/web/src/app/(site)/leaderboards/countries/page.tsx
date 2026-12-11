import type { CountryRow } from "@hype/contracts/stats";
import type { RegionStandings } from "@hype/contracts/stats-regions";
import type { Metadata } from "next";
import { PageHeader } from "@/components/site/page-header";
import { RegionStandingsStrip } from "@/components/stats/region-standings";
import { CountryStandingsTable } from "@/components/stats/standings-tables";
import { apiGetPublicForPage } from "@/lib/api";

export const metadata: Metadata = {
	description:
		"Countries and regions against each other, by the XP of their players.",
	title: "Country Leaderboards",
};

export default async function CountryLeaderboardPage() {
	const [{ items: rows }, regions] = await Promise.all([
		apiGetPublicForPage<{ items: CountryRow[] }>(
			"/api/stats/leaderboards/countries"
		),
		apiGetPublicForPage<RegionStandings>("/api/stats/leaderboards/regions"),
	]);
	return (
		<>
			<PageHeader
				description="Regions and countries against each other, by the total XP of their players. Open one to see its players."
				title="Country Leaderboards"
			/>
			<RegionStandingsStrip regions={regions.items} />
			<CountryStandingsTable rows={rows} />
		</>
	);
}

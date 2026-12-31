import type { CountryRow } from "@hype/contracts/stats";
import type { RegionStandings } from "@hype/contracts/stats-regions";
import type { Metadata } from "next";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageHeader } from "@/components/site/page-header";
import { RegionStandingsStrip } from "@/components/stats/region-standings";
import { CountryStandingsTable } from "@/components/stats/standings-tables";
import { apiGetPublicForPage } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Regions and countries of Titan's TF2 players ranked against each other by the total XP of their players. Open a region or country to see its best players.",
	path: "/leaderboards/countries",
	title: "Country leaderboards",
});

export default async function CountryLeaderboardPage() {
	const [{ items: rows }, regions] = await Promise.all([
		apiGetPublicForPage<{ items: CountryRow[] }>(
			"/api/stats/leaderboards/countries"
		),
		apiGetPublicForPage<RegionStandings>("/api/stats/leaderboards/regions"),
	]);
	return (
		<>
			<JsonLd
				data={breadcrumbList([
					{ name: "Leaderboards", path: "/leaderboards" },
					{ name: "Countries", path: "/leaderboards/countries" },
				])}
			/>
			<PageHeader
				description="Regions and countries against each other, by the total XP of their players. Open one to see its players."
				title="Country leaderboards"
			/>
			<RegionStandingsStrip regions={regions.items} />
			<CountryStandingsTable rows={rows} />
		</>
	);
}

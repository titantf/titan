import type { WorldMapData } from "@hype/contracts/stats";
import { Button } from "@hype/ui/components/button";
import type { Metadata } from "next";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { parseWorldMapView, WorldMap } from "@/components/stats/world-map";
import { apiGetPublicForPage } from "@/lib/api";

export const metadata: Metadata = {
	description: "Distribution of players worldwide.",
	title: "World Map",
};

/** host:port or ip:port — the legacy `?connect=` parameter was echoed raw (XSS). */
const CONNECT = /^[A-Za-z0-9.-]{1,253}:\d{1,5}$/u;

export default async function WorldMapPage({
	searchParams,
}: {
	searchParams: Promise<{ connect?: string; view?: string }>;
}) {
	const [{ connect, view }, data] = await Promise.all([
		searchParams,
		apiGetPublicForPage<WorldMapData>("/api/stats/worldmap"),
	]);
	const target = connect && CONNECT.test(connect) ? connect : null;
	return (
		<PageContainer className="max-w-7xl">
			<PageHeader
				actions={
					target ? (
						<Button
							nativeButton={false}
							render={
								<a href={`steam://connect/${target}`}>Connect to {target}</a>
							}
							size="sm"
						/>
					) : null
				}
				description="Where our players are. Markers show game server locations."
				title="World Map"
			/>
			<WorldMap
				data={data}
				hrefFor={(next) => {
					const query = new URLSearchParams();
					if (target) {
						query.set("connect", target);
					}
					if (next === "24h") {
						query.set("view", "24h");
					}
					const qs = query.toString();
					return qs ? `/worldmap?${qs}` : "/worldmap";
				}}
				view={parseWorldMapView(view)}
			/>
		</PageContainer>
	);
}

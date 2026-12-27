import type { WorldMapData } from "@hype/contracts/stats";
import { Button } from "@hype/ui/components/button";
import type { Metadata } from "next";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { JoinLink } from "@/components/servers/join-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { parseWorldMapView, WorldMap } from "@/components/stats/world-map";
import { apiGetPublicForPage } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";
import { steamConnectUrl } from "@/lib/steam-connect";

export const metadata: Metadata = pageMetadata({
	description:
		"A globe of where Titan's Team Fortress 2 players come from, counted by country for the last 24 hours and for all time, with the location of every game server.",
	path: "/worldmap",
	title: "World Map",
});

/** host:port or ip:port — the legacy `?connect=` parameter was echoed raw (XSS). */
const CONNECT = /^[a-z0-9.-]{1,253}:\d{1,5}$/i;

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
			<JsonLd
				data={breadcrumbList([{ name: "World Map", path: "/worldmap" }])}
			/>
			<PageHeader
				actions={
					target ? (
						<Button
							nativeButton={false}
							render={
								<JoinLink href={steamConnectUrl(target)}>
									Connect to {target}
								</JoinLink>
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

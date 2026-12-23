import { buttonVariants } from "@hype/ui/components/button";
import type { Metadata } from "next";
import { Suspense } from "react";

import { AdSlot } from "@/components/ads/ad-slot";
import { loadMapDatabase } from "@/components/map-db/list/load-maps";
import { MapDatabase } from "@/components/map-db/list/map-database";
import { MapListSkeleton } from "@/components/map-db/list/map-list-skeleton";
import { NextUpdateBand } from "@/components/map-db/list/next-update-band";
import { RequestBand } from "@/components/map-db/list/request-band";
import {
	type MapListState,
	parseListState,
} from "@/components/map-db/list/url-state";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Every map on Titan's TF2 servers with pictures, player ratings, hours played and who is on it now. Filter by game mode, sort the list or ask us to add a map.",
	path: "/maps",
	title: "Map Database",
});

type SearchParams = Record<string, string | string[] | undefined>;

/** Loads the list for the URL state; streams in behind the skeleton. */
async function MapDatabaseSection({ state }: { state: MapListState }) {
	const data = await loadMapDatabase(state);
	return <MapDatabase data={data} state={state} />;
}

export default async function MapsPage({
	searchParams,
}: {
	searchParams: Promise<SearchParams>;
}) {
	const state = parseListState(await searchParams);
	return (
		<PageContainer className="max-w-7xl">
			<JsonLd
				data={breadcrumbList([{ name: "Map Database", path: "/maps" }])}
			/>
			<PageHeader
				actions={
					<a
						className={buttonVariants({ size: "sm", variant: "secondary" })}
						href="#request"
					>
						Request a map
					</a>
				}
				description="Every map on our servers: how much it is played, how players rate it and who is on it right now."
				title="Map Database"
			/>
			<Suspense fallback={null}>
				<NextUpdateBand />
			</Suspense>
			<Suspense fallback={<MapListSkeleton />}>
				<MapDatabaseSection state={state} />
			</Suspense>
			<RequestBand />
			<AdSlot />
		</PageContainer>
	);
}

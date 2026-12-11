import { buttonVariants } from "@hype/ui/components/button";
import type { Metadata } from "next";
import { Suspense } from "react";

import { loadMapDatabase } from "@/components/map-db/list/load-maps";
import { MapDatabase } from "@/components/map-db/list/map-database";
import { MapListSkeleton } from "@/components/map-db/list/map-list-skeleton";
import { RequestBand } from "@/components/map-db/list/request-band";
import type { MapListState } from "@/components/map-db/list/url-state";
import { parseListState } from "@/components/map-db/list/url-state";
import { PageContainer, PageHeader } from "@/components/site/page-header";

export const metadata: Metadata = {
	description:
		"Every map on our servers with pictures, player ratings, hours played and who is playing it now.",
	title: "Maps",
};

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
			<Suspense fallback={<MapListSkeleton />}>
				<MapDatabaseSection state={state} />
			</Suspense>
			<RequestBand />
		</PageContainer>
	);
}

import type { MissionTimesList } from "@hype/contracts/mission-times";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import type { Metadata, Route } from "next";
import Link from "next/link";

import { docsUrl } from "@/components/core/docs-link";
import { mapPictureUrl } from "@/components/servers/modes";
import { prettyMap } from "@/components/servers/rotation-model";
import { PageHeader } from "@/components/site/page-header";
import { MissionCards, MissionMaps } from "@/components/stats/mission-cards";
import { MissionHeading } from "@/components/stats/mission-heading";
import { MissionMapHeader } from "@/components/stats/mission-map-header";
import { MissionPages } from "@/components/stats/mission-pages";
import { missionMapHref } from "@/components/stats/mission-path";
import { MissionServers } from "@/components/stats/mission-servers";
import { MISSION_TIMES_PATH } from "@/components/stats/mission-times";
import { apiGetPublic } from "@/lib/api";
import { loadMapCovers } from "@/lib/map-covers";
import { orNotFound } from "@/lib/page-read";
import { type PageSearchParams, paramOf } from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";

const API = "/api/stats/leaderboards/missions";
const TITLE = "MvM records";
/** The cards beside each other on a wide screen. */
const FIRST_ROW = 4;

interface Props {
	searchParams: Promise<PageSearchParams>;
}

const loadList = (map: string) =>
	orNotFound(apiGetPublic<MissionTimesList>(API, map ? { map } : {}));

export async function generateMetadata({
	searchParams,
}: Props): Promise<Metadata> {
	const map = paramOf(await searchParams, "map").trim();
	if (map) {
		return pageMetadata({
			description: `The Mann vs. Machine missions of ${prettyMap(map)} on Titan's Team Fortress 2 servers, with their best times.`,
			path: missionMapHref(map),
			title: `${prettyMap(map)}: ${TITLE}`,
		});
	}
	return pageMetadata({
		description:
			"The fastest teams on every MvM mission played on Titan, and the best time of each wave.",
		path: MISSION_TIMES_PATH,
		title: TITLE,
	});
}

/** The missions, and the pictures of the first ones to send with the page. */
async function loadCards(map: string) {
	const [list, covers] = await Promise.all([loadList(map), loadMapCovers()]);
	const first = list.items.slice(0, FIRST_ROW);
	return {
		...list,
		pictures: covers ? first.map((m) => mapPictureUrl(covers, m.map)) : [],
	};
}

/** The missions of one map: what `!times` opens. */
async function MapMissions({ map }: { map: string }) {
	const { items, pictures } = await loadCards(map);
	return (
		<>
			<MissionMapHeader empty={items.length === 0} map={map} />
			<div className="space-y-8">
				{items.length > 0 ? (
					<MissionCards missions={items} pictures={pictures} />
				) : (
					<Empty className="bg-muted/60">
						<EmptyHeader>
							<EmptyTitle>No MvM mission on this map</EmptyTitle>
							<EmptyDescription>
								Every map with missions is on the MvM records page.
							</EmptyDescription>
						</EmptyHeader>
						<EmptyContent>
							<Button
								nativeButton={false}
								render={<Link href={MISSION_TIMES_PATH} />}
								size="sm"
								variant="outline"
							>
								Show all maps
							</Button>
						</EmptyContent>
					</Empty>
				)}
				<MissionServers map={map} />
			</div>
		</>
	);
}

async function Overview() {
	const { items, maps, pictures } = await loadCards("");
	return (
		<>
			<PageHeader
				description={
					<>
						The fastest teams on every MvM mission, solo or together, and the
						best time of each wave.{" "}
						<Link
							className="underline underline-offset-2"
							href={docsUrl("community/leaderboards") as Route}
						>
							Which runs count
						</Link>
					</>
				}
				title={TITLE}
			/>
			<MissionPages shown="missions" />
			<div className="space-y-8">
				{items.length > 0 ? (
					<section aria-labelledby="missions-timed">
						<MissionHeading id="missions-timed">
							Missions with times
						</MissionHeading>
						<MissionCards missions={items} pictures={pictures} withMap />
					</section>
				) : (
					<p className="rounded-lg bg-muted/60 px-4 py-8 text-center text-muted-foreground text-sm">
						No ranked run yet. Finish a mission to set the first time.
					</p>
				)}
				<section aria-labelledby="missions-maps">
					<MissionHeading id="missions-maps">All maps</MissionHeading>
					<MissionMaps maps={maps} />
				</section>
			</div>
		</>
	);
}

export default async function MvmRecordsPage({ searchParams }: Props) {
	const map = paramOf(await searchParams, "map").trim();
	return map ? <MapMissions map={map} /> : <Overview />;
}

import type { MissionTimesBoard } from "@hype/contracts/mission-times";
import type { Metadata } from "next";
import { PageHeader } from "@/components/site/page-header";
import { MissionDifficulty } from "@/components/stats/mission-difficulty";
import { MissionPicker } from "@/components/stats/mission-picker";
import {
	MISSION_TIMES_PATH,
	missionTimesHref,
} from "@/components/stats/mission-times";
import { MissionTimesTable } from "@/components/stats/mission-times-table";
import { apiGetPublic } from "@/lib/api";
import { orNotFound } from "@/lib/page-read";
import { type PageSearchParams, paramOf } from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";

const API = "/api/stats/leaderboards/missions";

interface Props {
	searchParams: Promise<PageSearchParams>;
}

/** The asked mission ("" without one) and its board (`?x1000=1`: at x1000). */
async function load(searchParams: Props["searchParams"]) {
	const params = await searchParams;
	const asked = paramOf(params, "mission");
	const x1000 = paramOf(params, "x1000");
	const board = await orNotFound(
		apiGetPublic<MissionTimesBoard>(API, {
			...(asked ? { mission: asked } : {}),
			...(x1000 ? { x1000 } : {}),
		})
	);
	return { asked, board };
}

export async function generateMetadata({
	searchParams,
}: Props): Promise<Metadata> {
	const { asked, board } = await load(searchParams);
	const { mission, x1000 } = board;
	const name = x1000 ? `${mission.name} (x1000)` : mission.name;
	let path: string = MISSION_TIMES_PATH;
	if (asked) {
		path = missionTimesHref(asked, x1000 || undefined);
	}
	return pageMetadata({
		description:
			"The fastest teams on the Machine Attacks missions of Titan, with their time, players and date.",
		path,
		title: asked ? `Mission times: ${name}` : "Mission times",
	});
}

export default async function MissionTimesPage({ searchParams }: Props) {
	const { board } = await load(searchParams);
	const { items, mission, missions, x1000 } = board;
	const name = x1000 ? `${mission.name} at x1000` : mission.name;
	return (
		<>
			<PageHeader
				description="The 25 fastest teams on each Machine Attacks mission. The clock runs from the first wave to the end of the mission, breaks and retries included."
				title="Mission times"
			/>
			<MissionPicker missions={missions} selected={mission.id} x1000={x1000} />
			<MissionDifficulty mission={mission} x1000={x1000} />
			<MissionTimesTable
				caption={`Fastest teams on ${name}`}
				empty={`No ranked times on ${name} yet.`}
				key={`${mission.id}:${x1000}`}
				rows={items}
			/>
		</>
	);
}

import type { MissionRunDetail } from "@hype/contracts/mission-runs";
import type { Metadata } from "next";

import { mapPictureUrl } from "@/components/servers/modes";
import { missionTitle } from "@/components/stats/mission-name";
import { MissionRun } from "@/components/stats/mission-run";
import { missionRunHref } from "@/components/stats/mission-runs";
import { apiGetPublicForPage } from "@/lib/api";
import { loadMapCovers } from "@/lib/map-covers";
import { missionRunDescription } from "@/lib/og/mission-run-model";
import { readInterested } from "@/lib/read-interested";
import { pageMetadata } from "@/lib/seo";

interface Props {
	params: Promise<{ id: string }>;
}

const loadRun = async ({ params }: Props) =>
	apiGetPublicForPage<MissionRunDetail>(
		`/api/stats/leaderboards/missions/runs/${encodeURIComponent((await params).id)}`
	);

export async function generateMetadata(props: Props): Promise<Metadata> {
	const run = await loadRun(props);
	return pageMetadata({
		description: missionRunDescription(run),
		// opengraph-image.tsx next to this page draws the run's card.
		image: null,
		path: missionRunHref(run.id),
		title: missionTitle(run.mission, "run"),
	});
}

export default async function MissionRunPage(props: Props) {
	const run = await loadRun(props);
	const { id, map } = run.mission;
	const [want, covers] = await Promise.all([
		readInterested({ kind: "record", map, mission: id }),
		loadMapCovers(),
	]);
	return (
		<MissionRun
			cover={covers ? mapPictureUrl(covers, map) : undefined}
			run={run}
			want={want}
		/>
	);
}

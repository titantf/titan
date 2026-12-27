import type { MissionStars } from "@hype/contracts/mission-stars";
import type {
	MissionTimesBoard,
	MissionTimesList,
} from "@hype/contracts/mission-times";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { mapPictureUrl } from "@/components/servers/modes";
import { MissionBoard } from "@/components/stats/mission-board";
import { missionTitle, missionWithMap } from "@/components/stats/mission-name";
import { missionTimesHref } from "@/components/stats/mission-times";
import { apiGetPublic, apiGetPublicOrNull } from "@/lib/api";
import { loadMapCovers } from "@/lib/map-covers";
import { orNotFound } from "@/lib/page-read";
import { type PageSearchParams, paramOf } from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";

const CHOICES = ["season", "team", "x1000", "extended", "version", "invalid"];
/** What the star times differ by; every team size is on the page. */
const STAR_CHOICES = ["x1000", "extended"];

interface Props {
	params: Promise<{ mission: string }>;
	searchParams: Promise<PageSearchParams>;
}

/** The mission in the address with the chosen filters the read knows. */
async function queryOf(props: Props, choices: readonly string[]) {
	const search = await props.searchParams;
	const query: Record<string, string> = {};
	try {
		query.mission = decodeURIComponent((await props.params).mission);
	} catch {
		notFound();
	}
	for (const key of choices) {
		const value = paramOf(search, key);
		if (value) {
			query[key] = value;
		}
	}
	return query;
}

/** The records of the mission in the address, at the chosen filters. */
const loadBoard = async (props: Props): Promise<MissionTimesBoard> =>
	await orNotFound(
		apiGetPublic<MissionTimesBoard>(
			"/api/stats/leaderboards/missions/board",
			await queryOf(props, CHOICES)
		)
	);

const loadStars = async (props: Props): Promise<MissionStars | null> =>
	await apiGetPublicOrNull<MissionStars>(
		"/api/stats/leaderboards/missions/stars",
		await queryOf(props, STAR_CHOICES)
	);

export async function generateMetadata(props: Props): Promise<Metadata> {
	const { mission } = await loadBoard(props);
	return pageMetadata({
		description: `The fastest teams on ${missionWithMap(mission)} on Titan, and the best time of each wave.`,
		// opengraph-image.tsx next to this page draws the mission's card.
		image: null,
		path: missionTimesHref(mission.id),
		title: missionTitle(mission, "records"),
	});
}

export default async function MissionRecordsPage(props: Props) {
	const [board, stars, list, covers] = await Promise.all([
		loadBoard(props),
		loadStars(props),
		apiGetPublicOrNull<MissionTimesList>("/api/stats/leaderboards/missions"),
		loadMapCovers(),
	]);
	return (
		<MissionBoard
			board={board}
			cover={covers ? mapPictureUrl(covers, board.mission.map) : undefined}
			stars={stars}
			timed={list?.items ?? []}
		/>
	);
}

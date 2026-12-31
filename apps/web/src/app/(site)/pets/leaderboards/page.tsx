import type { PetBoardId, PetsLeaderboard } from "@hype/contracts/pets/boards";
import type { Metadata } from "next";

import {
	PET_BOARDS_PATH,
	PetBoardSwitch,
	petBoardOf,
} from "@/components/pets/pet-board-switch";
import { PetBoardTable } from "@/components/pets/pet-boards";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { RememberedList } from "@/components/site/remembered-list";
import { apiGetPublic } from "@/lib/api";
import { orNotFound } from "@/lib/page-read";
import { type PageSearchParams, paramOf } from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";

const API = "/api/stats/leaderboards/pets";
/** The API works the boards out once an hour and serves them with a 60 s cache. */
const REVALIDATE = 60;

const ABOUT: Record<PetBoardId, string> = {
	level: "The highest pet of each player, by the XP it earned.",
	rarest:
		"The rarest pet of each player: how many shop eggs it takes, on average, for that rarity and Unusual effect. Adopted pets are not listed.",
	species:
		"How many species each player has found. A pet that was sold or traded away still counts.",
};

export const metadata: Metadata = pageMetadata({
	description:
		"The best pets on Titan: the highest levels, the most species found and the rarest pets.",
	path: PET_BOARDS_PATH,
	title: "Pet leaderboards",
});

interface Props {
	searchParams: Promise<PageSearchParams>;
}

export default async function PetLeaderboardsPage({ searchParams }: Props) {
	const board = petBoardOf(paramOf(await searchParams, "board"));
	const data = await orNotFound(
		apiGetPublic<PetsLeaderboard>(API, {}, { revalidate: REVALIDATE })
	);
	return (
		<PageContainer className="max-w-7xl">
			<PageHeader
				description={`${ABOUT[board]} Top 25. Players with a private profile or inventory are not listed. Updated every hour.`}
				title="Pet leaderboards"
			/>
			<RememberedList choices="board" name="board-pets">
				<PetBoardSwitch board={board} />
				<PetBoardTable board={board} data={data} />
			</RememberedList>
		</PageContainer>
	);
}

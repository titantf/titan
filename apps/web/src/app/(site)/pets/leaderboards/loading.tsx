import { PetBoardSwitch } from "@/components/pets/pet-board-switch";
import { PetBoardTable } from "@/components/pets/pet-boards";
import { PageContainer } from "@/components/site/page-header";
import { BoardLoading } from "@/components/stats/board-loading";
import { LOADING_PETS } from "@/components/stats/board-samples";

export default function PetsLoading() {
	return (
		<PageContainer className="max-w-7xl">
			<BoardLoading
				description="The highest pet of each player, by the XP it earned. Top 25. Players with a private profile or inventory are not listed. Updated every hour."
				id="pets"
				title="Pet leaderboards"
			>
				<PetBoardSwitch board="level" />
				<PetBoardTable board="level" data={LOADING_PETS} />
			</BoardLoading>
		</PageContainer>
	);
}

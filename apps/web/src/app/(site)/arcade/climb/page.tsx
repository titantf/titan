import type { Metadata } from "next";

import { ClimbBoardSection } from "@/components/arcade/climb/climb-board";
import { ClimbGame } from "@/components/arcade/climb/climb-game";
import { PageContainer, PageHeader } from "@/components/site/page-header";

export const metadata: Metadata = {
	description:
		"The Climb: a daily tower game in the browser, the same tower for everyone.",
	title: "The Climb",
};

export default function ClimbPage() {
	return (
		<PageContainer className="space-y-5">
			<PageHeader
				description="Quick games between rounds. A new tower every day at 00:00 UTC."
				title="The Climb"
			/>
			<ClimbGame />
			<ClimbBoardSection />
		</PageContainer>
	);
}

import type { Metadata } from "next";

import { MissingScreen } from "@/components/core/missing-screen";
import { missingTitle } from "@/lib/seo";

const TITLE = "Mission not found";

export const metadata: Metadata = { title: missingTitle(TITLE) };

export default function MissionNotFound() {
	return (
		<MissingScreen
			description="No mission has this name. Check the spelling, or pick one from the list."
			href="/leaderboards/missions"
			label="See all missions"
			title={TITLE}
		/>
	);
}

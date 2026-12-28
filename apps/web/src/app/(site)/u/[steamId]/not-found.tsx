import type { Metadata } from "next";

import { MissingScreen } from "@/components/core/missing-screen";
import { missingTitle } from "@/lib/seo";

const TITLE = "Player page not found";

export const metadata: Metadata = { title: missingTitle(TITLE) };

export default function PlayerPageNotFound() {
	return (
		<MissingScreen
			description="This player never joined Titan, or the page is not open to you."
			href="/leaderboards"
			label="Leaderboards"
			title={TITLE}
		/>
	);
}

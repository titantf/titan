import type { Metadata } from "next";

import { MissingScreen } from "@/components/core/missing-screen";
import { missingTitle } from "@/lib/seo";

const TITLE = "Run not found";

export const metadata: Metadata = { title: missingTitle(TITLE) };

export default function RunNotFound() {
	return (
		<MissingScreen
			description="This run is not on the record list. Its link may be wrong."
			href="/leaderboards/missions"
			label="See all missions"
			title={TITLE}
		/>
	);
}

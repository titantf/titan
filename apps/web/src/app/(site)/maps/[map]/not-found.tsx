import type { Metadata } from "next";

import { MissingScreen } from "@/components/core/missing-screen";
import { missingTitle } from "@/lib/seo";

const TITLE = "Map not found";

export const metadata: Metadata = { title: missingTitle(TITLE) };

export default function MapNotFound() {
	return (
		<MissingScreen
			description="Titan has no map with this name. Check the spelling, or pick one from the list."
			href="/maps"
			label="See all maps"
			title={TITLE}
		/>
	);
}

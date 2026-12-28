import type { Metadata } from "next";

import { MissingScreen } from "@/components/core/missing-screen";
import { missingTitle } from "@/lib/seo";

const TITLE = "Workshop page not found";

export const metadata: Metadata = { title: missingTitle(TITLE) };

export default function WorkshopNotFound() {
	return (
		<MissingScreen
			description="This work was deleted, or it is not open to you."
			href="/workshop"
			label="Go to the workshop"
			title={TITLE}
		/>
	);
}

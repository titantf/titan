import type { Metadata } from "next";

import { MissingScreen } from "@/components/core/missing-screen";
import { missingTitle } from "@/lib/seo";

const TITLE = "Event not found";

export const metadata: Metadata = { title: missingTitle(TITLE) };

export default function EventNotFound() {
	return (
		<MissingScreen
			description="This event was deleted, or it is not open to you."
			href="/events"
			label="See all events"
			title={TITLE}
		/>
	);
}

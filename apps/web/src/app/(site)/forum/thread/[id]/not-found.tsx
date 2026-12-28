import type { Metadata } from "next";

import { MissingScreen } from "@/components/core/missing-screen";
import { missingTitle } from "@/lib/seo";

const TITLE = "Thread not found";

export const metadata: Metadata = { title: missingTitle(TITLE) };

export default function ThreadNotFound() {
	return (
		<MissingScreen
			description="This thread was deleted, or it is not open to you."
			href="/forum"
			label="Go to the forum"
			title={TITLE}
		/>
	);
}

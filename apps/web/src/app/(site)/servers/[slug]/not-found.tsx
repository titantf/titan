import type { Metadata } from "next";

import { MissingScreen } from "@/components/core/missing-screen";
import { missingTitle } from "@/lib/seo";

const TITLE = "Server not found";

export const metadata: Metadata = { title: missingTitle(TITLE) };

export default function ServerNotFound() {
	return (
		<MissingScreen
			description="This server is gone, or it moved to a new address."
			href="/servers"
			label="See all servers"
			title={TITLE}
		/>
	);
}

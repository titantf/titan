import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { PageContainer } from "@/components/site/page-header";
import { InsightsView } from "@/components/social/insights/profile/insights-view";
import { getMe } from "@/lib/session";

const PATH = "/insights";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "Insights",
};

/**
 * A player's own Insights (#924): views, viewers, followers and every post's
 * numbers. The server gives them to that player alone, and to staff who open
 * someone's from the staff console (`?player=`).
 */
export default async function InsightsPage() {
	if (!(await getMe())) {
		const asked = (await headers()).get("x-request-path") ?? "";
		const back = asked.startsWith(`${PATH}?`) ? asked : PATH;
		redirect(`/login?callbackURL=${encodeURIComponent(back)}`);
	}
	return (
		<PageContainer>
			<Suspense>
				<InsightsView />
			</Suspense>
		</PageContainer>
	);
}

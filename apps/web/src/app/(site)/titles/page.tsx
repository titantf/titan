// Titles: the weekly region owners and the titles of the day, who holds each
// now and who is leading the race for the next period.
import type { TitlesPage } from "@hype/contracts/titles";
import type { Metadata } from "next";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { TITLES_PATH } from "@/components/titles/query";
import { TitlesView } from "@/components/titles/titles-view";
import { apiGet } from "@/lib/api";

export const metadata: Metadata = {
	description:
		"Titles of the day and the weekly region owners: who holds each title now and who is leading the race for the next one.",
	title: "Titles",
};

export default async function TitlesRoute() {
	// With the page, so the plaques are there at first paint. If the API is
	// down the client view shows the error with a retry.
	const initial = await apiGet<TitlesPage>(TITLES_PATH).catch(() => null);
	return (
		<PageContainer>
			<PageHeader
				description="Be the best at something for a day and wear its title beside your name for the next one, here and in game."
				title="Titles"
			/>
			<TitlesView initial={initial} />
		</PageContainer>
	);
}

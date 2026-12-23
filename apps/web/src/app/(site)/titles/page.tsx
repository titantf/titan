// Titles: the titles of the day and the weekly region owners, a tab each: who
// holds each now, who has held it the most and who leads the race for the next
// period, then the titles players have earned for good.
import {
	TITLE_HOLDERS_MAX_ROWS,
	TITLE_HOLDERS_PER_TITLE,
	type TitleHolders,
} from "@hype/contracts/title-holders";
import type { TitlesPage } from "@hype/contracts/titles";
import type { Metadata } from "next";

import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SubNav } from "@/components/site/sub-nav";
import { EarnedTitles } from "@/components/titles/earned-titles";
import { TITLES_PATH } from "@/components/titles/query";
import { TitlesView } from "@/components/titles/titles-view";
import { apiGet } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Titles of the day and weekly region owners on Titan: who holds each title now, who has held it the most and who leads the race for the next, worn beside the name on site and in game.",
	path: "/titles",
	title: "Titles",
});

const TABS = [
	{ exact: true, href: "/titles", title: "Daily" },
	{ href: "/titles?tab=weekly", title: "Weekly" },
];

export default async function TitlesRoute({
	searchParams,
}: {
	searchParams: Promise<{ tab?: string | string[] }>;
}) {
	// With the page, so the plaques are there at first paint. If the API is
	// down the client view shows the error with a retry.
	const [{ tab }, initial, held] = await Promise.all([
		searchParams,
		apiGet<TitlesPage>(TITLES_PATH).catch(() => null),
		apiGet<TitleHolders>(`${TITLES_PATH}/holders`, {
			holders: TITLE_HOLDERS_PER_TITLE,
			limit: TITLE_HOLDERS_MAX_ROWS,
		}).catch(() => null),
	]);
	return (
		<PageContainer>
			<JsonLd data={breadcrumbList([{ name: "Titles", path: "/titles" }])} />
			<PageHeader
				description="Be the best at something for a day or a week and wear its title beside your name for the next one, here and in game."
				title="Titles"
			/>
			<SubNav items={TABS} label="Titles" scroll={false} />
			<TitlesView
				initial={initial}
				tab={tab === "weekly" ? "weekly" : "daily"}
			/>
			<EarnedTitles rows={held?.rows ?? []} />
		</PageContainer>
	);
}

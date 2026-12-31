// Titles: the titles of the day and the weekly region owners, a page each: who
// holds each now, who has held it the most and who leads the race for the next
// period, then the titles players have earned for good.
import {
	TITLE_HOLDERS_MAX_ROWS,
	TITLE_HOLDERS_PER_TITLE,
	type TitleHolders,
} from "@hype/contracts/title-holders";
import type { TitlesPage as TitlesData } from "@hype/contracts/titles";

import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SubNav } from "@/components/site/sub-nav";
import { TITLES_PAGES, type TitlesTab } from "@/config/titles-pages";
import { apiGet } from "@/lib/api";

import { EarnedTitles } from "./earned-titles";
import { EarnedTitlesFailed } from "./earned-titles-failed";
import { TITLES_PATH } from "./query";
import { TitlesView } from "./titles-view";

const TABS = [TITLES_PAGES.daily, TITLES_PAGES.weekly].map(({ path, tab }) => ({
	exact: true,
	href: path,
	title: tab,
}));

export async function TitlesPage({ tab }: { tab: TitlesTab }) {
	// With the page, so the plaques are there at first paint. If the API is
	// down the client view shows the error with a retry.
	const [initial, held] = await Promise.all([
		apiGet<TitlesData>(TITLES_PATH).catch(() => null),
		apiGet<TitleHolders>(`${TITLES_PATH}/holders`, {
			holders: TITLE_HOLDERS_PER_TITLE,
			limit: TITLE_HOLDERS_MAX_ROWS,
		}).catch(() => null),
	]);
	const { daily } = TITLES_PAGES;
	const page = TITLES_PAGES[tab];
	const crumbs = tab === "daily" ? [daily] : [daily, page];
	return (
		<PageContainer>
			<JsonLd
				data={breadcrumbList(
					crumbs.map(({ path, title }) => ({ name: title, path }))
				)}
			/>
			<PageHeader
				description="Be the best at something for a day or a week and wear its title beside your name for the next one, here and in game."
				title={page.title}
			/>
			<SubNav items={TABS} label="Titles" scroll={false} />
			<TitlesView initial={initial} tab={tab} />
			{held ? <EarnedTitles rows={held.rows} /> : <EarnedTitlesFailed />}
		</PageContainer>
	);
}

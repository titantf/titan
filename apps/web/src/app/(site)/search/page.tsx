import type { Metadata } from "next";

import { SearchView } from "@/components/core/search-view";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import {
	cutWords,
	type PageSearchParams,
	searchQueryOf,
} from "@/lib/search-query";
import { NOINDEX, pageMetadata } from "@/lib/seo";

const ABOUT =
	"Pages, players, items, maps, guilds, help and everything else on the site.";

/** Search results stay out of search engines. */
export const metadata: Metadata = {
	...pageMetadata({
		description: ABOUT,
		path: "/search",
		title: "Search",
	}),
	...NOINDEX,
};

export default async function SearchPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	const q = searchQueryOf(await searchParams);
	return (
		<PageContainer>
			<PageHeader description={ABOUT} title="Search" />
			<SearchView initialQuery={cutWords(q, 64)} />
		</PageContainer>
	);
}

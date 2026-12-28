import type { StadiumsResponse } from "@hype/contracts/pets/stadiums-api";
import type { Metadata } from "next";

import { StadiumsView } from "@/components/pets/stadiums/stadiums-view";
import { ListSearch } from "@/components/site/list-search";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { PageLinks, pageParam } from "@/components/support/page-links";
import { apiGetForPage } from "@/lib/api";
import {
	type PageSearchParams,
	paramOf,
	searchQueryOf,
} from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";

const PATH = "/pets/stadiums";
const SEARCH_MAX = 60;

export const metadata: Metadata = pageMetadata({
	description:
		"Every Team Fortress 2 map on Titan has a pet stadium. See which guild or player holds it, challenge them with your pets and earn credits while you hold it.",
	path: PATH,
	title: "Pet stadiums",
});

/** Every stadium (#3613). The words and the page are in the URL. */
export default async function PetStadiumsPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	const params = await searchParams;
	const q = searchQueryOf(params).slice(0, SEARCH_MAX).trim();
	const data = await apiGetForPage<StadiumsResponse>("/api/pets/stadiums", {
		page: pageParam(paramOf(params, "page") || undefined),
		q: q || undefined,
	});
	return (
		<PageContainer className="space-y-5">
			<PageHeader
				description="Every map has one. Play on the map, put a pet in or beat the pets there, and earn credits for each hour you hold it."
				title="Pet stadiums"
			/>
			<StadiumsView
				data={data}
				q={q}
				search={<ListSearch label="Search maps" placeholder="Search by map" />}
			/>
			<PageLinks
				page={data.page}
				pages={data.pages}
				pathname={PATH}
				query={{ q: q || undefined }}
			/>
		</PageContainer>
	);
}

import type { Metadata } from "next";

import { SearchView } from "@/components/core/search-view";
import { PageContainer, PageHeader } from "@/components/site/page-header";

export const metadata: Metadata = { title: "Search" };

export default async function SearchPage({
	searchParams,
}: {
	searchParams: Promise<{ q?: string }>;
}) {
	const { q } = await searchParams;
	return (
		<PageContainer>
			<PageHeader
				description="Players, servers, items, posts and forum threads."
				title="Search"
			/>
			<SearchView initialQuery={(q ?? "").slice(0, 64)} />
		</PageContainer>
	);
}

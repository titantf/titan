import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Input } from "@hype/ui/components/input";
import type { Metadata } from "next";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { ProfileDirectoryList } from "@/components/social/profile-directory-list";
import { ProfileLookup } from "@/components/social/profile-lookup";
import type { ProfileDirectory } from "@/components/social/types";
import { pageParam } from "@/components/support/page-links";
import { apiGet } from "@/lib/api";
import { type PageSearchParams, searchQueryOf } from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Find any Titan player by name, SteamID, profile id or custom URL, or browse the directory of Team Fortress 2 players with their country and who is online now.",
	path: "/profiles",
	title: "Profiles",
});

interface Props {
	searchParams: Promise<PageSearchParams>;
}

const PAGE_SIZE = 30;
/** The longest name the search box and the API take. */
const MAX_QUERY = 64;

/** Legacy profiles.php search form + a player directory. */
export default async function ProfilesPage({ searchParams }: Props) {
	// The list scrolls on by itself; a ?page= link (no script) starts there.
	const params = await searchParams;
	const q = searchQueryOf(params).slice(0, MAX_QUERY);
	const data = await apiGet<ProfileDirectory>("/api/social/profiles", {
		limit: PAGE_SIZE,
		page: pageParam(params.page),
		q: q || undefined,
	});
	return (
		<PageContainer>
			<JsonLd
				data={breadcrumbList([{ name: "Profiles", path: "/profiles" }])}
			/>
			<PageHeader
				description="Find players by name, SteamID, profile id or custom URL."
				title="Profiles"
			/>
			{/* The finder comes before the list: the list grows as it is scrolled,
			    so on a phone a box below it can never be reached. */}
			<div className="grid grid-cols-1 gap-x-6 gap-y-3 lg:grid-cols-[minmax(0,1fr)_300px] lg:grid-rows-[auto_1fr]">
				<form action="/profiles" className="flex min-w-0 gap-2">
					<Input
						aria-label="Search players"
						defaultValue={q}
						maxLength={MAX_QUERY}
						name="q"
						placeholder="Search by name or SteamID"
					/>
					<Button type="submit" variant="outline">
						Search
					</Button>
				</form>
				<aside className="lg:col-start-2 lg:row-span-2 lg:row-start-1">
					<ProfileLookup />
				</aside>
				<section className="min-w-0">
					{data.items.length === 0 ? (
						<Empty className="border border-dashed">
							<EmptyHeader>
								<EmptyTitle>No players found</EmptyTitle>
								<EmptyDescription>
									Try a different name or SteamID.
								</EmptyDescription>
							</EmptyHeader>
						</Empty>
					) : (
						<ProfileDirectoryList first={data} limit={PAGE_SIZE} q={q} />
					)}
				</section>
			</div>
		</PageContainer>
	);
}

import { buttonVariants } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { cn } from "@hype/ui/lib/utils";
import { BriefcaseIcon, HammerIcon, PlusIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import type {
	WorkshopFilters,
	WorkshopList,
} from "@/components/workshop/types";
import {
	WorkshopSidebar,
	WorkshopToolbar,
} from "@/components/workshop/workshop-filters";
import { WorkshopGrid } from "@/components/workshop/workshop-grid";
import { apiGet, apiGetPublic } from "@/lib/api";
import { countLabel } from "@/lib/format";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"The Titan workshop: items, weapons, maps and missions made by players for the TF2 servers. Rate submissions and follow which ones are accepted into the game.",
	path: "/workshop",
	title: "Workshop",
});

type SearchParams = Record<string, string | string[] | undefined>;

const QUERY_KEYS = [
	"search",
	"types",
	"statuses",
	"scope",
	"items",
	"maps",
	"missionMaps",
	"tiers",
	"waves",
	"rafmod",
	"sort",
] as const;

export default async function WorkshopPage({
	searchParams,
}: {
	searchParams: Promise<SearchParams>;
}) {
	const params = await searchParams;
	const query: Record<string, string> = {};
	for (const key of QUERY_KEYS) {
		const value = params[key];
		if (typeof value === "string" && value) {
			query[key] = value;
		}
	}
	// The list is endless: an old `?page=N` link starts there, nothing writes it.
	const page = typeof params.page === "string" ? params.page : undefined;
	const [list, filters] = await Promise.all([
		apiGet<WorkshopList>("/api/workshop/submissions", { ...query, page }),
		apiGetPublic<WorkshopFilters>(
			"/api/workshop/filters",
			{},
			{ revalidate: 60 }
		),
	]);
	// The filter widgets read the URL from this prop, not useSearchParams():
	// no Suspense boundary that React would reveal late above the grid (CLS).
	const queryString = new URLSearchParams(query).toString();

	return (
		<PageContainer className="max-w-7xl">
			<JsonLd
				data={breadcrumbList([{ name: "Workshop", path: "/workshop" }])}
			/>
			<PageHeader
				actions={
					<>
						<Link
							className={cn(buttonVariants({ variant: "secondary" }))}
							href="/workshop/contracts"
						>
							<BriefcaseIcon />
							Workshop contracts
						</Link>
						<Link className={cn(buttonVariants())} href="/workshop/new">
							<PlusIcon />
							Submit
						</Link>
					</>
				}
				description="The future is imagined and built by players, for players."
				title="Workshop"
			/>
			<div className="grid gap-8 lg:grid-cols-[1fr_220px]">
				<div className="min-w-0 space-y-4">
					<WorkshopToolbar
						filters={filters}
						query={queryString}
						total={list.total}
					/>
					{list.items.length === 0 ? (
						<Empty className="border">
							<EmptyHeader>
								<HammerIcon className="mx-auto size-8 text-muted-foreground" />
								<EmptyTitle>No Submissions</EmptyTitle>
								<EmptyDescription>
									Nothing matches these filters yet.
								</EmptyDescription>
							</EmptyHeader>
						</Empty>
					) : (
						<WorkshopGrid first={list} query={query} />
					)}
					<p className="text-muted-foreground text-xs tabular-nums">
						{countLabel(list.total, "submission")}
					</p>
				</div>
				<aside className="hidden lg:block">
					<WorkshopSidebar filters={filters} query={queryString} />
				</aside>
			</div>
		</PageContainer>
	);
}

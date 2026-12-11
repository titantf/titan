import { Badge } from "@hype/ui/components/badge";
import { buttonVariants } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { cn } from "@hype/ui/lib/utils";
import { BriefcaseIcon, HammerIcon, PlusIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import {
	ON_MEDIA_BADGE,
	Stars,
	StatusBadge,
} from "@/components/workshop/shared";
import type {
	WorkshopFilters,
	WorkshopList,
} from "@/components/workshop/types";
import {
	WorkshopSidebar,
	WorkshopToolbar,
} from "@/components/workshop/workshop-filters";
import { apiGet, apiGetPublic } from "@/lib/api";
import { formatNumber } from "@/lib/format";

export const metadata: Metadata = {
	description:
		"Explore and rate creations by players to get them officially accepted into our servers.",
	title: "Workshop",
};

type SearchParams = Record<string, string | string[] | undefined>;

const QUERY_KEYS = [
	"search",
	"types",
	"statuses",
	"scope",
	"items",
	"maps",
	"sort",
	"page",
] as const;

function pageHref(params: SearchParams, page: number): Route {
	const qs = new URLSearchParams();
	for (const key of QUERY_KEYS) {
		const value = params[key];
		if (typeof value === "string" && value && key !== "page") {
			qs.set(key, value);
		}
	}
	qs.set("page", String(page));
	return `/workshop?${qs.toString()}` as Route;
}

export default async function WorkshopPage({
	searchParams,
}: {
	searchParams: Promise<SearchParams>;
}) {
	const params = await searchParams;
	const query = Object.fromEntries(
		QUERY_KEYS.map((k) => [
			k,
			typeof params[k] === "string" ? (params[k] as string) : undefined,
		])
	);
	const [list, filters] = await Promise.all([
		apiGet<WorkshopList>("/api/workshop/submissions", query),
		apiGetPublic<WorkshopFilters>(
			"/api/workshop/filters",
			{},
			{ revalidate: 60 }
		),
	]);
	// The filter widgets read the URL from this prop, not useSearchParams():
	// no Suspense boundary that React would reveal late above the grid (CLS).
	const queryString = new URLSearchParams(
		Object.entries(query).filter(
			(entry): entry is [string, string] => typeof entry[1] === "string"
		)
	).toString();
	const from = list.total === 0 ? 0 : (list.page - 1) * list.limit + 1;
	const to = Math.min(list.page * list.limit, list.total);

	return (
		<PageContainer className="max-w-7xl">
			<PageHeader
				actions={
					<>
						<Link
							className={cn(buttonVariants({ variant: "secondary" }))}
							href="/workshop/contracts"
						>
							<BriefcaseIcon />
							Player Jobs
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
					<WorkshopToolbar query={queryString} />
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
						<div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
							{list.items.map((item) => (
								<Link
									className="group overflow-hidden rounded-xl border bg-card transition-colors hover:bg-tint-strong"
									href={`/workshop/${item.id}`}
									key={item.id}
								>
									<div className="relative aspect-square bg-muted">
										{item.thumbnail ? (
											// biome-ignore lint/performance/noImgElement: arbitrary user-provided image hosts
											<img
												alt=""
												className="size-full object-cover"
												height={200}
												loading="lazy"
												src={item.thumbnail}
												width={200}
											/>
										) : (
											<HammerIcon className="absolute inset-0 m-auto size-8 text-muted-foreground" />
										)}
										<div className="absolute top-2 left-2 flex gap-1">
											{item.result === "pending" ? null : (
												<StatusBadge onMedia result={item.result} />
											)}
											{item.deleted ? (
												<Badge className={ON_MEDIA_BADGE} variant="destructive">
													Deleted
												</Badge>
											) : null}
										</div>
									</div>
									<div className="space-y-1 p-3">
										<h2 className="truncate font-medium text-sm">
											{item.title}
										</h2>
										<Stars stars={item.rating.stars} />
										<p className="truncate text-muted-foreground text-xs">
											{item.type}
											{item.subtitle ? `, ${item.subtitle}` : ""}
										</p>
										<p className="truncate text-muted-foreground text-xs">
											by {item.author.name}
										</p>
									</div>
								</Link>
							))}
						</div>
					)}
					<div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground text-xs">
						<span>
							Showing {formatNumber(from)}–{formatNumber(to)} of{" "}
							{formatNumber(list.total)} submissions
						</span>
						{list.pages > 1 ? (
							<div className="flex gap-2">
								<Link
									aria-disabled={list.page <= 1}
									className={cn(
										buttonVariants({ size: "sm", variant: "outline" }),
										list.page <= 1 && "pointer-events-none opacity-50"
									)}
									href={pageHref(params, Math.max(1, list.page - 1))}
								>
									Previous
								</Link>
								<span className="self-center font-mono">
									{list.page} / {list.pages}
								</span>
								<Link
									aria-disabled={list.page >= list.pages}
									className={cn(
										buttonVariants({ size: "sm", variant: "outline" }),
										list.page >= list.pages && "pointer-events-none opacity-50"
									)}
									href={pageHref(params, Math.min(list.pages, list.page + 1))}
								>
									Next
								</Link>
							</div>
						) : null}
					</div>
				</div>
				<aside className="order-first lg:order-last">
					<WorkshopSidebar filters={filters} query={queryString} />
				</aside>
			</div>
		</PageContainer>
	);
}

"use client";

import type { UpdateCard, UpdatesPage } from "@hype/contracts/updates";
import { updatePath } from "@hype/contracts/updates-limits";
import { Button } from "@hype/ui/components/button";
import { useInfiniteQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { useRef } from "react";

import { ViewerDate } from "@/components/core/viewer-date";
import { SnowCap } from "@/components/seasonal/snow-cap";
import { MoreSkeleton } from "@/components/site/load-more";
import { QueryError } from "@/components/site/query-state";
import { joinPages, nextPageOf } from "@/components/updates/hub-feed";
import { MajorBadge } from "@/components/updates/update-card";
import { useNearEnd } from "@/components/updates/use-near-end";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";

import { DateTile } from "./date-tile";
import { EventBanner } from "./event-banner";
import { EVENT_PICTURE } from "./utils";

const fetchPage = (page: number) =>
	api.get<UpdatesPage>("/api/updates", {
		page: page > 1 ? page : undefined,
		type: "event",
	});

interface YearGroup {
	items: UpdateCard[];
	year: number;
}

/** Entries by UTC year, newest first, in the order the API sent them. */
export function byYear(items: readonly UpdateCard[]): YearGroup[] {
	const groups: YearGroup[] = [];
	for (const item of items) {
		const year = new Date(item.date).getUTCFullYear();
		const last = groups.at(-1);
		if (last?.year === year) {
			last.items.push(item);
		} else {
			groups.push({ items: [item], year });
		}
	}
	return groups;
}

/**
 * A past event as the events pages draw one: its banner (or the events'
 * gradient), the date over it, then title and summary. It opens the event's
 * entry in Updates, which shows the event itself.
 */
export function PastEventCard({ item }: { item: UpdateCard }) {
	const href = updatePath(item.slug) as Route;
	return (
		<article className="group relative flex w-full flex-col overflow-hidden rounded-2xl bg-card transition-colors hover:bg-tint">
			<SnowCap />
			<Link href={href} prefetch={false} tabIndex={-1}>
				<EventBanner
					className="aspect-[2/1] w-full"
					event={{ banner: item.cover?.url || EVENT_PICTURE, id: item.id }}
				>
					<DateTile
						at={item.date}
						className="absolute top-3 left-3 bg-background text-foreground shadow-sm"
					/>
					{item.major ? (
						<div className="absolute top-3 right-3">
							<MajorBadge />
						</div>
					) : null}
				</EventBanner>
			</Link>
			<div className="flex flex-1 flex-col gap-2 p-4">
				<ViewerDate
					at={item.date}
					className="font-medium text-muted-foreground text-xs"
				/>
				<Link
					className="font-semibold text-base leading-snug hover:underline pointer-coarse:-my-[1px] pointer-coarse:py-[1px]"
					href={href}
					prefetch={false}
				>
					<span className="line-clamp-2">{item.title}</span>
				</Link>
				{item.summary ? (
					<p className="line-clamp-3 text-muted-foreground text-sm">
						{item.summary}
					</p>
				) : null}
			</div>
		</article>
	);
}

/**
 * Event history on /events: every past titan.tf event (seasons, holidays,
 * Advent calendars, Secret Santa rounds), by year, in the events' card grid.
 * Older pages load as the reader nears the end.
 */
export function EventHistory({
	initial,
	years,
}: {
	/** The first page, from the server. Absent: it could not be read there. */
	initial?: UpdatesPage;
	/** Events per year, from the Updates facets. */
	years: readonly { count: number; year: number }[];
}) {
	const query = useInfiniteQuery({
		getNextPageParam: nextPageOf,
		initialData: initial && {
			pageParams: [initial.page],
			pages: [initial],
		},
		initialPageParam: 1,
		queryFn: ({ pageParam }) => fetchPage(pageParam),
		queryKey: ["events", "history"],
		staleTime: 60_000,
	});
	const {
		data,
		error,
		fetchNextPage,
		hasNextPage,
		isFetchNextPageError,
		isFetchingNextPage,
		isPending,
		refetch,
	} = query;
	const pages = data?.pages ?? [];
	const items = joinPages(pages);
	const total = pages.at(-1)?.total ?? 0;
	const yearCounts = new Map(years.map((y) => [y.year, y.count]));
	const oldest = years.at(-1)?.year;

	const end = useRef<HTMLDivElement>(null);
	useNearEnd(
		end,
		hasNextPage && !isFetchingNextPage && !isFetchNextPageError,
		fetchNextPage
	);

	if (data && total === 0) {
		return null;
	}
	return (
		<section aria-labelledby="event-history" className="scroll-mt-20" id="past">
			<div className="mb-3 flex items-baseline gap-2">
				<h2
					className="font-display font-extrabold text-2xl uppercase leading-none"
					id="event-history"
				>
					Event history
				</h2>
				{total > 0 ? (
					<span className="text-muted-foreground text-xs">
						{countLabel(total, "event")}
						{oldest ? ` since ${oldest}` : ""}
					</span>
				) : null}
			</div>
			<div className="space-y-8">
				{byYear(items).map((group) => {
					const count = yearCounts.get(group.year);
					return (
						<section
							aria-labelledby={`events-${group.year}`}
							className="space-y-3"
							key={group.year}
						>
							<div className="flex items-baseline gap-2">
								<h3
									className="font-display font-extrabold text-2xl tabular-nums leading-none"
									id={`events-${group.year}`}
								>
									{group.year}
								</h3>
								{count ? (
									<span className="text-muted-foreground text-xs">
										{countLabel(count, "event")}
									</span>
								) : null}
							</div>
							<ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
								{group.items.map((item) => (
									<li className="flex" key={item.id}>
										<PastEventCard item={item} />
									</li>
								))}
							</ol>
						</section>
					);
				})}
			</div>
			<div className="pt-3" ref={end}>
				{error && !data ? (
					<QueryError
						error={error}
						onRetry={() => refetch()}
						title="Couldn't load the event history"
					/>
				) : null}
				{isFetchNextPageError ? (
					<QueryError
						error={error}
						onRetry={() => fetchNextPage()}
						title="Couldn't load older events"
					/>
				) : null}
				{isPending || isFetchingNextPage ? (
					<MoreSkeleton
						className="h-60 rounded-2xl"
						count={1}
						label="Loading older events"
					/>
				) : null}
				{hasNextPage && !isFetchNextPageError && !isFetchingNextPage ? (
					<div className="flex justify-center">
						<Button onClick={() => fetchNextPage()} variant="outline">
							Load older events
						</Button>
					</div>
				) : null}
			</div>
		</section>
	);
}

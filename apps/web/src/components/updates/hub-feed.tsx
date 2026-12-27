"use client";

import type { UpdateCard, UpdatesPage } from "@hype/contracts/updates";
import { Button } from "@hype/ui/components/button";
import { useInfiniteQuery } from "@tanstack/react-query";
import { ArrowUpIcon } from "lucide-react";
import Link from "next/link";
import { useRef } from "react";

import { QueryError } from "@/components/site/query-state";
import { useListRestore } from "@/components/site/use-list-restore";
import { useNearEnd } from "@/components/updates/use-near-end";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { type HubParams, hubHref, hubQuery, oldestFirst } from "./hub-params";
import { UpdateTimeline } from "./update-timeline";

/** The page after `last`, or nothing when `last` is the last one. */
export const nextPageOf = (last: UpdatesPage) =>
	last.page < last.pages ? last.page + 1 : undefined;

/** The loaded pages as one list, each entry once (an entry published while
 * scrolling shifts the pages, so the next page can repeat the last card). */
export function joinPages(pages: readonly UpdatesPage[]): UpdateCard[] {
	const seen = new Set<string>();
	const out: UpdateCard[] = [];
	for (const page of pages) {
		for (const item of page.items) {
			if (!seen.has(item.id)) {
				seen.add(item.id);
				out.push(item);
			}
		}
	}
	return out;
}

/** "Showing 1 to 48 of 396 updates from 2017" over the loaded list. */
export function rangeText({
	first,
	loaded,
	noun,
	total,
	year,
}: {
	/** The page the list starts on. */
	first: UpdatesPage;
	loaded: number;
	noun: readonly [string, string];
	total: number;
	year?: number;
}) {
	const what = total === 1 ? noun[0] : noun[1];
	const when = year ? ` from ${year}` : "";
	if (loaded >= total) {
		return `${formatNumber(total)} ${what}${when}`;
	}
	const from = (first.page - 1) * first.limit + 1;
	const to = from + loaded - 1;
	return `Showing ${formatNumber(from)} to ${formatNumber(to)} of ${formatNumber(total)} ${what}${when}`;
}

/**
 * The timeline that keeps going: the server sends the first page, and the
 * next one loads as the reader nears the end. Under the list a plain
 * "Load older updates" link (newer ones when the oldest come first) to the
 * next page stays, so the history still pages without scripts and for search
 * engines (`rel="next"`). Back and Forward load the same pages again and come
 * back to the same spot.
 */
export function HubFeed({
	initial,
	noun,
	params,
	words,
	years,
}: {
	initial: UpdatesPage;
	noun: readonly [string, string];
	params: HubParams;
	words: readonly string[];
	/** Entries per year (with the chosen label, when one is chosen). */
	years: readonly { count: number; year: number }[];
}) {
	const query = useInfiniteQuery({
		getNextPageParam: nextPageOf,
		initialData: { pageParams: [initial.page], pages: [initial] },
		initialPageParam: initial.page,
		queryFn: ({ pageParam }) =>
			api.get<UpdatesPage>(
				"/api/updates",
				hubQuery({ ...params, page: pageParam })
			),
		queryKey: [
			"updates",
			"hub",
			params.type ?? "",
			params.year ?? 0,
			params.q,
			params.sort ?? "",
			initial.page,
		],
		staleTime: 60_000,
	});
	const {
		data: { pages },
		fetchNextPage,
		hasNextPage,
		isFetchNextPageError,
		isFetchingNextPage,
	} = query;
	useListRestore(query, { id: "updates" });
	const items = joinPages(pages);
	const last = pages.at(-1) ?? initial;
	const { total } = last;
	const next = nextPageOf(last);
	// What the list starts with, what comes next and what it ends with.
	const [start, further, finish] = oldestFirst(params)
		? ["oldest", "newer", "newest"]
		: ["newest", "older", "oldest"];
	const yearCounts = new Map(years.map((y) => [y.year, y.count]));

	// Load the next page when the end of the list comes near. A failed load
	// waits for the retry button, so a broken connection does not loop.
	const end = useRef<HTMLDivElement>(null);
	useNearEnd(
		end,
		hasNextPage && !isFetchingNextPage && !isFetchNextPageError,
		fetchNextPage
	);

	return (
		<>
			{params.q ? null : (
				<p className="text-muted-foreground text-sm" role="status">
					{rangeText({
						first: initial,
						loaded: items.length,
						noun,
						total,
						year: params.year,
					})}
				</p>
			)}
			{initial.page > 1 ? (
				<Button
					className="w-full"
					nativeButton={false}
					render={<Link href={hubHref(params, { page: 1 })} />}
					size="sm"
					variant="outline"
				>
					<ArrowUpIcon /> Show the {start} {noun[1]}
				</Button>
			) : null}
			<UpdateTimeline
				items={items}
				noun={noun}
				words={words}
				yearCounts={yearCounts}
			/>
			<div className="pt-2" ref={end}>
				{isFetchNextPageError ? (
					<QueryError
						error={query.error}
						onRetry={() => fetchNextPage()}
						title={`Could not load ${further} ${noun[1]}`}
					/>
				) : null}
				{next && !isFetchNextPageError ? (
					<Button
						aria-busy={isFetchingNextPage || undefined}
						className="w-full"
						disabled={isFetchingNextPage}
						nativeButton={false}
						render={
							<Link
								href={hubHref(params, { page: next })}
								onClick={(event) => {
									event.preventDefault();
									fetchNextPage();
								}}
								rel="next"
								scroll={false}
							/>
						}
						variant="outline"
					>
						{isFetchingNextPage
							? `Loading ${further} ${noun[1]}…`
							: `Load ${further} ${noun[1]}`}
					</Button>
				) : null}
				{next ? null : (
					<p className="py-2 text-center text-muted-foreground text-sm">
						{params.q
							? `That is every ${noun[0]} that matches.`
							: `You have reached the ${finish} ${noun[0]}.`}
					</p>
				)}
			</div>
		</>
	);
}

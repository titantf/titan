"use client";

import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import type { Route } from "next";
import Link from "next/link";

import { SearchResultBody } from "@/components/core/search-result";
import {
	useDebouncedQuery,
	useSiteSearch,
} from "@/components/core/use-site-search";
import { QueryState, SkeletonList } from "@/components/site/query-state";

import { searchPageHref } from "./composer-state";

/**
 * The floating composer's search results (loaded the first time the bar
 * switches to Search): the site search the /search page and the search
 * palette use (`GET /api/core/search`), drawn as one list in the bar's
 * drawer, with the full results page at the end.
 */
export function ComposerSearchResults({
	query,
	onPick,
}: {
	query: string;
	/** A result was opened: the drawer closes. */
	onPick: () => void;
}) {
	const debounced = useDebouncedQuery(query);
	const search = useSiteSearch(debounced);
	return (
		<QueryState
			empty={
				<Empty className="py-6">
					<EmptyHeader>
						<EmptyTitle>No results</EmptyTitle>
						<EmptyDescription>Nothing matches “{debounced}”.</EmptyDescription>
					</EmptyHeader>
				</Empty>
			}
			error={search.error}
			errorTitle="Couldn't search"
			isEmpty={search.isSuccess && search.total === 0}
			loading={!search.ready || search.isPending}
			onRetry={search.refetch}
			skeleton={
				<div aria-label="Searching" className="space-y-1.5 p-2" role="status">
					<SkeletonList className="h-9 rounded-lg" count={4} />
				</div>
			}
		>
			<div className="space-y-2 py-1">
				{search.sections.map((section) => (
					<section aria-label={section.title} key={section.key}>
						<h3 className="px-2.5 pt-1 pb-1 font-semibold text-muted-foreground text-xs">
							{section.title}
						</h3>
						<ul>
							{section.items.map((item) => (
								<li key={`${section.key}-${item.id}`}>
									<Link
										className="flex min-h-11 items-center gap-2.5 rounded-xl px-2.5 py-1.5 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
										href={item.href as Route}
										onClick={onPick}
									>
										<SearchResultBody
											item={item}
											titleClassName="font-medium text-sm"
										/>
									</Link>
								</li>
							))}
						</ul>
					</section>
				))}
				<Link
					className="flex min-h-11 items-center rounded-xl px-2.5 font-medium text-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
					href={searchPageHref(debounced) as Route}
					onClick={onPick}
				>
					See all results
				</Link>
			</div>
		</QueryState>
	);
}

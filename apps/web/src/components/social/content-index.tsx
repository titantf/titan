import { searchWords } from "@hype/contracts/search-words";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import type { Route } from "next";
import type { ReactNode } from "react";

import {
	ClearListFilters,
	ListFilter,
	ListSort,
	ListToolbar,
} from "@/components/site/list-controls";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import type { DatedCard } from "./content-order";
import {
	contentSorts,
	defaultContentSort,
	orderCards,
	readContentParams,
	yearOptions,
} from "./content-order";
import type { ListResponse } from "./types";

/**
 * The body of the blog and patch note indexes: a search box with a year
 * filter and a sort, then drafts (editors) and published posts. While
 * searching it says how many match, marks the words, and shows a clear
 * "no match" state with a way back.
 */
export function ContentIndex<T extends DatedCard>({
	data,
	query,
	params,
	withVersion = false,
	path,
	noun,
	searchLabel,
	placeholder,
	emptyTitle,
	grid,
}: {
	data: ListResponse<T>;
	query: string;
	/** `?sort=` and `?year=` as the page got them. */
	params: { sort?: string; year?: string };
	/** Offer "Version" as a sort (patch notes). */
	withVersion?: boolean;
	/** The page itself, e.g. "/patches" (the "Show all" link). */
	path: Route;
	/** ["patch note", "patch notes"]. */
	noun: readonly [string, string];
	searchLabel: string;
	placeholder: string;
	emptyTitle: string;
	grid: (items: T[], words: readonly string[]) => ReactNode;
}) {
	const words = searchWords(query);
	const allDrafts = data.canEdit ? data.drafts : [];
	const searching = words.length > 0;
	const sorts = contentSorts(withVersion, searching);
	const years = yearOptions([...data.published, ...allDrafts], params.year);
	const { sort, year } = readContentParams(params, sorts, years, searching);
	const drafts = orderCards(allDrafts, sort, year);
	const published = orderCards(data.published, sort, year);
	const narrowed = words.length > 0 || year !== "";
	const total = published.length + drafts.length;
	const publishedEmpty = narrowed
		? `No published ${noun[1]} match`
		: emptyTitle;
	return (
		<div className="space-y-6">
			<div className="space-y-2">
				<ListToolbar
					search={<ListSearch label={searchLabel} placeholder={placeholder} />}
				>
					{years.length > 1 || year !== "" ? (
						<ListFilter
							allLabel="All years"
							label="Year"
							options={years}
							param="year"
							value={year}
						/>
					) : null}
					<ListSort
						defaultValue={defaultContentSort(searching)}
						options={sorts}
						value={sort}
					/>
					<ClearListFilters params={["year"]} />
				</ListToolbar>
				<SearchSummary
					clearHref={path}
					count={total}
					noun={noun}
					query={words.length > 0 ? query : ""}
				/>
			</div>
			{narrowed && total === 0 ? (
				<NoMatches
					clearHref={path}
					query={words.length > 0 ? query : ""}
					what={noun[1]}
				/>
			) : (
				<>
					{drafts.length > 0 ? (
						<section className="space-y-3">
							<h2 className="text-muted-foreground text-sm font-medium">
								Drafts
							</h2>
							{grid(drafts, words)}
						</section>
					) : null}
					<section className="space-y-3">
						{/* Always present (visually hidden for readers) so the cards'
						    titles do not skip a level under the page h1. */}
						<h2
							className={
								data.canEdit
									? "text-muted-foreground text-sm font-medium"
									: "sr-only"
							}
						>
							Published
						</h2>
						{published.length === 0 ? (
							<Empty className="border border-dashed">
								<EmptyHeader>
									<EmptyTitle>{publishedEmpty}</EmptyTitle>
									{narrowed ? (
										<EmptyDescription>Only drafts match.</EmptyDescription>
									) : null}
								</EmptyHeader>
							</Empty>
						) : (
							grid(published, words)
						)}
					</section>
				</>
			)}
		</div>
	);
}

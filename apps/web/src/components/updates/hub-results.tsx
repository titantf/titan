import type { UpdatesFacets, UpdatesPage } from "@hype/contracts/updates";
import {
	DEFAULT_UPDATES_SORT,
	updateLabel,
} from "@hype/contracts/updates-limits";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import Link from "next/link";

import { SearchSummary } from "@/components/site/list-search-states";
import { countLabel } from "@/lib/format";
import { HubFeed } from "./hub-feed";
import { HubFilterSheet } from "./hub-filter-sheet";
import { HubToolbar, LabelFilter, YearFilter } from "./hub-filters";
import { type HubParams, hubHref } from "./hub-params";

/** What the list counts ("1 blog post", "12 updates"). */
const nounOf = (params: HubParams): readonly [string, string] =>
	params.type === "blog" ? ["blog post", "blog posts"] : ["update", "updates"];

/** The list with nothing chosen: every update, or every blog post. */
const plainHref = (params: HubParams) =>
	hubHref({
		page: 1,
		q: "",
		type: params.type === "blog" ? "blog" : undefined,
	});

/** Nothing matches the search or the filters: say so, offer the way back. */
function NoMatches({ params }: { params: HubParams }) {
	const [, many] = nounOf(params);
	const label = params.type ? updateLabel(params.type) : null;
	const filtered = Boolean(label || params.year);
	const where = [
		label ? `with the label ${label}` : "",
		params.year ? `from ${params.year}` : "",
	]
		.filter(Boolean)
		.join(" ");
	const title = [
		`No ${many}`,
		where,
		params.q ? `match “${params.q}”` : "to show",
	]
		.filter(Boolean)
		.join(" ");
	return (
		<Empty className="rounded-2xl bg-card">
			<EmptyHeader>
				<EmptyTitle className="text-balance">{title}</EmptyTitle>
				<EmptyDescription>
					{params.q
						? "Search looks for whole words. Try fewer or other words, or search the whole history."
						: "Try another year, or show the whole history."}
				</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>
				<Button
					nativeButton={false}
					render={<Link href={plainHref(params)} />}
					size="sm"
				>
					{params.q && filtered ? "Clear search and filters" : null}
					{params.q && !filtered ? "Clear the search" : null}
					{params.q ? null : "Clear the filters"}
				</Button>
			</EmptyContent>
		</Empty>
	);
}

/** A page number past the last page (an old link after entries were removed). */
function PastTheEnd({
	data,
	params,
}: {
	data: UpdatesPage;
	params: HubParams;
}) {
	return (
		<Empty className="rounded-2xl bg-card">
			<EmptyHeader>
				<EmptyTitle>There is no page {data.page}</EmptyTitle>
				<EmptyDescription>
					{countLabel(data.total, ...nounOf(params))} fill{" "}
					{countLabel(data.pages, "page")}.
				</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>
				<Button
					nativeButton={false}
					render={<Link href={hubHref(params, { page: data.pages })} />}
					size="sm"
				>
					Go to the last page
				</Button>
			</EmptyContent>
		</Empty>
	);
}

function Listing({
	data,
	facets,
	params,
	words,
}: {
	data: UpdatesPage;
	facets: UpdatesFacets;
	params: HubParams;
	words: readonly string[];
}) {
	const noun = nounOf(params);
	const labelled = params.type && params.type !== "blog";
	const narrowed = Boolean(params.q || labelled || params.year);
	if (data.total === 0) {
		return narrowed ? (
			<NoMatches params={params} />
		) : (
			<Empty className="rounded-2xl bg-card">
				<EmptyHeader>
					<EmptyTitle>No {noun[1]} yet</EmptyTitle>
				</EmptyHeader>
			</Empty>
		);
	}
	if (data.items.length === 0) {
		return <PastTheEnd data={data} params={params} />;
	}
	return (
		<HubFeed
			initial={data}
			noun={noun}
			params={params}
			words={words}
			years={facets.years}
		/>
	);
}

/**
 * The counts the filters show, scoped to each other: under a label the years
 * are the years of its updates (a year without one does not show), and in a
 * year the labels count that year, so no filter leads to an empty list.
 */
function scopeFacets(facets: UpdatesFacets, params: HubParams): UpdatesFacets {
	const { type, year } = params;
	const years = type
		? facets.typeYears
				.filter((t) => t.type === type)
				.map(({ count, year: y }) => ({ count, year: y }))
		: facets.years;
	const types = year
		? facets.typeYears
				.filter((t) => t.year === year)
				.map(({ count, type: t }) => ({ count, type: t }))
		: facets.types;
	return { ...facets, types, years };
}

/**
 * Search, order and labels on top; the timeline (or its empty state),
 * which loads further pages as the reader scrolls; the years as a rail beside
 * it on wide screens and a row of chips above it on a tablet. On a phone the
 * label and the year open from a Filters button in the shared sheet.
 */
export function HubResults({
	data,
	facets: allFacets,
	params,
	words,
}: {
	data: UpdatesPage;
	facets: UpdatesFacets;
	params: HubParams;
	words: readonly string[];
}) {
	const facets = scopeFacets(allFacets, params);
	const blog = params.type === "blog";
	const noun = nounOf(params);
	const total = allFacets.years
		.filter((y) => !params.year || y.year === params.year)
		.reduce((sum, y) => sum + y.count, 0);
	const labels = blog ? null : (
		<LabelFilter facets={facets} params={params} total={total} />
	);
	// The blog has no labels, so with posts from one year only the phone's
	// Filters sheet would open empty.
	const hasFilters = !blog || facets.years.length > 1 || Boolean(params.year);
	return (
		<div className="space-y-6">
			<div className="space-y-3">
				<HubToolbar
					blog={blog}
					filters={
						hasFilters ? (
							<HubFilterSheet
								active={(params.type && !blog ? 1 : 0) + (params.year ? 1 : 0)}
								clearHref={hubHref(params, { type: null, year: null })}
								showLabel={`Show ${countLabel(data.total, ...noun)}`}
							>
								{labels}
								<YearFilter facets={facets} params={params} variant="sheet" />
							</HubFilterSheet>
						) : null
					}
					sort={params.q ? undefined : (params.sort ?? DEFAULT_UPDATES_SORT)}
				/>
				<div className="hidden space-y-3 md:block">
					{labels}
					<YearFilter facets={facets} params={params} variant="row" />
				</div>
			</div>
			<div className="grid gap-x-10 gap-y-6 lg:grid-cols-[10.5rem_minmax(0,1fr)]">
				<aside className="hidden lg:block">
					<div className="sticky top-20">
						<YearFilter facets={facets} params={params} variant="rail" />
					</div>
				</aside>
				<div className="min-w-0 max-w-3xl space-y-5">
					{params.q && data.total > 0 ? (
						<SearchSummary
							clearHref={plainHref(params)}
							count={data.total}
							noun={noun}
							query={params.q}
						/>
					) : null}
					<Listing data={data} facets={facets} params={params} words={words} />
				</div>
			</div>
		</div>
	);
}

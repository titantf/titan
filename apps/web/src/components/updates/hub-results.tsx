import type { UpdatesFacets, UpdatesPage } from "@hype/contracts/updates";
import {
	UPDATE_TYPE_LABELS,
	type UpdateType,
} from "@hype/contracts/updates-limits";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { CalendarDaysIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { SearchSummary } from "@/components/site/list-search-states";
import { countLabel } from "@/lib/format";
import { HubFeed } from "./hub-feed";
import { HubToolbar, TypeFilter, YearFilter } from "./hub-filters";
import { type HubParams, hubHref } from "./hub-params";

const HUB = "/updates" as Route;

/** The noun of a type in a count ("1 blog post", "12 blog posts"). */
const COUNT_NOUN: Record<UpdateType | "all", readonly [string, string]> = {
	all: ["update", "updates"],
	announcement: ["announcement", "announcements"],
	blog: ["blog post", "blog posts"],
	event: ["event", "events"],
	patch: ["patch note", "patch notes"],
	promo: ["promo", "promos"],
	update: ["update", "updates"],
};

/** What is narrowing the list, in words ("Patch notes from 2018"). */
function narrowedBy(params: HubParams) {
	const kind = params.type ? UPDATE_TYPE_LABELS[params.type] : "";
	const when = params.year ? `from ${params.year}` : "";
	return [kind, when].filter(Boolean).join(" ");
}

/** Nothing matches the search or the filters: say so, offer the way back. */
function NoMatches({ params }: { params: HubParams }) {
	const filters = narrowedBy(params);
	const title = params.q
		? `No updates match “${params.q}”${filters ? ` in ${filters}` : ""}`
		: `No ${filters ? filters.toLowerCase() : "updates"} to show`;
	return (
		<Empty className="rounded-2xl bg-card">
			<EmptyHeader>
				<EmptyTitle className="text-balance">{title}</EmptyTitle>
				<EmptyDescription>
					{params.q
						? "Search looks for whole words. Try fewer or other words, or search the whole history."
						: "Try another type or year, or show the whole history."}
				</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>
				<Button nativeButton={false} render={<Link href={HUB} />} size="sm">
					{params.q && filters ? "Clear search and filters" : null}
					{params.q && !filters ? "Clear the search" : null}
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
					{countLabel(data.total, "update")} fill{" "}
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
	const narrowed = Boolean(params.q || params.type || params.year);
	if (data.total === 0) {
		return narrowed ? (
			<NoMatches params={params} />
		) : (
			<Empty className="rounded-2xl bg-card">
				<EmptyHeader>
					<EmptyTitle>No updates published</EmptyTitle>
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
			noun={COUNT_NOUN[params.type ?? "all"]}
			params={params}
			words={words}
			years={facets.years}
		/>
	);
}

/**
 * The counts the filters show, scoped to each other: under a type the years
 * are that type's years (a year without one does not show), and in a year
 * the types are the ones that year has, so no filter leads to an empty list.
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
 * Search and type filter on top; the timeline (or its empty state), which
 * loads older pages as the reader scrolls; the years as a rail beside it on wide screens and a row of chips
 * above it on a phone.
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
	return (
		<div className="space-y-6">
			<div className="space-y-3">
				<HubToolbar />
				{facets.types.length > 1 || params.type ? (
					<TypeFilter facets={facets} params={params} />
				) : null}
				<YearFilter facets={facets} params={params} variant="row" />
			</div>
			<div className="grid gap-x-10 gap-y-6 lg:grid-cols-[10.5rem_minmax(0,1fr)]">
				<aside className="hidden lg:block">
					<div className="sticky top-20">
						<YearFilter facets={facets} params={params} variant="rail" />
					</div>
				</aside>
				<div className="min-w-0 max-w-3xl space-y-5">
					{params.type === "event" ? (
						<Button
							nativeButton={false}
							render={<Link href={"/events" as Route} />}
							size="sm"
							variant="outline"
						>
							<CalendarDaysIcon /> Live and upcoming events
						</Button>
					) : null}
					{params.q && data.total > 0 ? (
						<SearchSummary
							clearHref={HUB}
							count={data.total}
							noun={["update", "updates"]}
							query={params.q}
						/>
					) : null}
					<Listing data={data} facets={facets} params={params} words={words} />
				</div>
			</div>
		</div>
	);
}

import type { BalanceListId } from "@hype/contracts/balance/lists";
import type {
	BalanceSuggestion,
	BalanceSuggestionPage,
	BalanceSuggestionSort,
	BalanceSuggestionView,
} from "@hype/contracts/balance/suggestions";
import { Empty, EmptyHeader, EmptyTitle } from "@hype/ui/components/empty";
import type { Route } from "next";
import type { ReactNode } from "react";

import { RememberedList } from "@/components/site/remembered-list";
import { PageLinks } from "@/components/support/page-links";

import { SuggestionControls } from "./suggestion-controls";
import { listParams } from "./vote-links";

export interface SuggestionQuery {
	page: number;
	sort: BalanceSuggestionSort;
	view: BalanceSuggestionView;
	weapon?: string;
}

const VIEWS: Record<BalanceSuggestionView, { empty: string; title: string }> = {
	decided: { empty: "No vote is decided yet", title: "Decided votes" },
	open: {
		empty: "Nobody has a change open to votes right now",
		title: "Open votes",
	},
	passed: {
		empty: "No change waits for staff right now",
		title: "Passed, waiting for staff",
	},
};

const PAGE_NUMBER = /^[1-9]\d{0,4}$/;

/** The list's part of an address; anything else in it is left out. */
export function suggestionQuery(
	params: Record<string, string | string[] | undefined>,
	defaultView: BalanceSuggestionView
): SuggestionQuery {
	const { page, sort, view, weapon } = params;
	return {
		page: typeof page === "string" && PAGE_NUMBER.test(page) ? Number(page) : 1,
		sort: sort === "votes" ? "votes" : "new",
		view:
			view === "open" || view === "passed" || view === "decided"
				? view
				: defaultView,
		...(typeof weapon === "string" && weapon && weapon.length <= 63
			? { weapon }
			: {}),
	};
}

/** Suggestions with their controls and page links, for players and staff. */
export function SuggestionList({
	children,
	defaultView,
	episode,
	list,
	name,
	pathname,
	query,
	result,
	rules,
}: {
	/** One card. */
	children: (suggestion: BalanceSuggestion) => ReactNode;
	defaultView: BalanceSuggestionView;
	/** Of the subtitles below the votes: the links of the list keep it. */
	episode?: string;
	/** For a page that shows every list, each under its own `list`. */
	list?: BalanceListId;
	/** Unique on the site: what the view is remembered under. */
	name: string;
	pathname: string;
	query: SuggestionQuery;
	result: BalanceSuggestionPage;
	/** One line under the heading: how a vote works. */
	rules?: ReactNode;
}) {
	const { sort, view, weapon } = query;
	const { empty, title } = VIEWS[view];
	return (
		<RememberedList
			choices={list ? "list view sort" : "view sort"}
			linkedBy="weapon page"
			name={name}
		>
			<section aria-labelledby="votes" className="space-y-4">
				<div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
					<div className="min-w-0 space-y-1">
						<h2 className="scroll-mt-20 font-semibold text-xl" id="votes">
							{title}
						</h2>
						{rules ? (
							<p className="text-muted-foreground text-sm">{rules}</p>
						) : null}
					</div>
					<SuggestionControls
						defaultView={defaultView}
						episode={episode}
						list={list}
						pathname={pathname}
						sort={sort}
						sorts={result.total > 1}
						view={view}
						weapon={weapon}
					/>
				</div>
				{result.items.length === 0 ? (
					<Empty className="bg-card py-12">
						<EmptyHeader>
							<EmptyTitle>{empty}</EmptyTitle>
						</EmptyHeader>
					</Empty>
				) : (
					<ul className="grid items-stretch gap-3 lg:grid-cols-2">
						{result.items.map(children)}
					</ul>
				)}
				<PageLinks
					page={result.page}
					pages={result.pages}
					pathname={pathname as Route}
					query={{
						...(list ? listParams(list) : {}),
						episode,
						sort,
						view,
						weapon,
					}}
					scroll={false}
				/>
			</section>
		</RememberedList>
	);
}

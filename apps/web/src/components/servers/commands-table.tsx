"use client";

import { filterByWords, searchWords } from "@hype/contracts/search-words";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { type ComponentProps, useMemo } from "react";

import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { useListUrl } from "@/components/site/list-url";
import { RememberedReset } from "@/components/site/remembered-list";
import { listHref } from "@/lib/search-query";

import { CommandsList } from "./commands-list";
import { CommandsTypeFilter } from "./commands-type-filter";

import type { CommandItem } from "./types";

/**
 * A search that found nothing. When the chosen type (it is remembered) is why,
 * the button leads to the matches of the other types.
 */
function NoCommands({
	clearHref,
	elsewhere,
	ofType,
	query,
}: {
	clearHref: ComponentProps<typeof NoMatches>["clearHref"];
	/** Matches in every type together. */
	elsewhere: number;
	/** Whether one type is chosen. */
	ofType: boolean;
	query: string;
}) {
	const what = ofType ? "commands of this type" : "commands";
	return elsewhere > 0 ? (
		<NoMatches
			clearHref={listHref("/commands", { q: query })}
			clearLabel={`Show ${elsewhere} in all types`}
			query={query}
			what={what}
		/>
	) : (
		<NoMatches clearHref={clearHref} query={query} what={what} />
	);
}

/**
 * Legacy commands.php DataTable (Type / Command / Alias / Description). The
 * words of `query` (`?q=`) are searched in the command, alias and
 * description, inside the chosen type (`?type=`, so the view survives
 * navigation and can be shared).
 */
export function CommandsTable({
	items,
	query,
}: {
	items: CommandItem[];
	query: string;
}) {
	const { params, update } = useListUrl();
	const categories = useMemo(
		() => [...new Set(items.map((i) => i.category))].sort(),
		[items]
	);
	const picked = params.get("type") ?? "";
	const category = categories.includes(picked) ? picked : "all";
	/* Clearing the search keeps the chosen type. */
	const clearHref = listHref("/commands", {
		type: category === "all" ? null : category,
	});
	const words = searchWords(query);
	const matches = filterByWords(
		items,
		query,
		(i) => `${i.command} ${i.alias} ${i.description}`
	);
	const filtered = matches.filter(
		(i) => category === "all" || i.category === category
	);
	return (
		<div className="space-y-3">
			<div className="max-w-xl space-y-2">
				<ListSearch
					label="Search commands"
					placeholder="Search commands by name, alias or description"
				/>
				<SearchSummary
					clearHref={clearHref}
					count={filtered.length}
					noun={
						category === "all"
							? ["command", "commands"]
							: ["command of this type", "commands of this type"]
					}
					query={words.length > 0 ? query : ""}
				/>
			</div>
			{categories.length > 1 ? (
				<div className="flex flex-wrap items-center gap-2">
					<CommandsTypeFilter
						categories={categories}
						category={category}
						count={filtered.length}
						onCategory={(next) =>
							update({ type: next === "all" ? null : next })
						}
					/>
					<RememberedReset />
				</div>
			) : null}
			{filtered.length === 0 && words.length > 0 ? (
				<NoCommands
					clearHref={clearHref}
					elsewhere={matches.length}
					ofType={category !== "all"}
					query={query}
				/>
			) : null}
			{filtered.length === 0 && words.length === 0 ? (
				<Empty>
					<EmptyHeader>
						<EmptyTitle>No commands found</EmptyTitle>
						<EmptyDescription>Nothing of this type yet.</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : null}
			{filtered.length > 0 ? (
				<CommandsList items={filtered} words={words} />
			) : null}
		</div>
	);
}

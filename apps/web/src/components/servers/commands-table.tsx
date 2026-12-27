"use client";

import { filterByWords, searchWords } from "@hype/contracts/search-words";
import { Badge } from "@hype/ui/components/badge";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { useMemo } from "react";

import { Highlight } from "@/components/site/highlight";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { useListUrl } from "@/components/site/list-url";
import { RememberedReset } from "@/components/site/remembered-list";
import { listHref } from "@/lib/search-query";

import { CommandsTypeFilter } from "./commands-type-filter";

import type { CommandItem } from "./types";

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
	const filtered = filterByWords(
		items.filter((i) => category === "all" || i.category === category),
		query,
		(i) => `${i.command} ${i.alias} ${i.description}`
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
					noun={["command", "commands"]}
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
				<NoMatches clearHref={clearHref} query={query} what="commands" />
			) : null}
			{filtered.length === 0 && words.length === 0 ? (
				<Empty className="border border-dashed">
					<EmptyHeader>
						<EmptyTitle>No commands found</EmptyTitle>
						<EmptyDescription>Nothing of this type yet.</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : null}
			{filtered.length > 0 ? (
				<div className="rounded-lg bg-tint">
					{/* Set widths: the rows come in while the page loads, and columns
					    as wide as their longest word moved at every new row. */}
					<Table className="min-w-[56rem] table-fixed">
						<TableHeader>
							<TableRow>
								<TableHead className="w-48 pl-4">Type</TableHead>
								<TableHead className="w-60">Command</TableHead>
								<TableHead className="w-52">Alias</TableHead>
								<TableHead className="pr-4">Description</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{filtered.map((c) => (
								<TableRow key={c.id}>
									<TableCell className="pl-4">
										<Badge variant="outline">{c.category}</Badge>
									</TableCell>
									<TableCell className="wrap-anywhere whitespace-normal font-mono text-xs">
										<Highlight text={c.command} words={words} />
									</TableCell>
									<TableCell className="wrap-anywhere whitespace-normal font-mono text-muted-foreground text-xs">
										{c.alias ? <Highlight text={c.alias} words={words} /> : "-"}
									</TableCell>
									<TableCell className="wrap-anywhere whitespace-normal pr-4 text-sm">
										<Highlight text={c.description} words={words} />
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</div>
			) : null}
		</div>
	);
}

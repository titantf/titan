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
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { useMemo, useState } from "react";

import { Highlight } from "@/components/site/highlight";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";

import type { CommandItem } from "./types";

/**
 * Legacy commands.php DataTable (Type / Command / Alias / Description). The
 * words of `query` (`?q=`) are searched in the command, alias and
 * description, inside the chosen type.
 */
export function CommandsTable({
	items,
	query,
}: {
	items: CommandItem[];
	query: string;
}) {
	const [category, setCategory] = useState<string>("all");
	const categories = useMemo(
		() => [...new Set(items.map((i) => i.category))].sort(),
		[items]
	);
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
					clearHref="/commands"
					count={filtered.length}
					noun={["command", "commands"]}
					query={words.length > 0 ? query : ""}
				/>
			</div>
			{categories.length > 1 ? (
				<ToggleGroup
					aria-label="Command type"
					className="flex-wrap"
					onValueChange={(value) => setCategory(value[0] ?? "all")}
					size="sm"
					value={[category]}
					variant="outline"
				>
					<ToggleGroupItem value="all">All</ToggleGroupItem>
					{categories.map((c) => (
						<ToggleGroupItem key={c} value={c}>
							{c}
						</ToggleGroupItem>
					))}
				</ToggleGroup>
			) : null}
			{filtered.length === 0 && words.length > 0 ? (
				<NoMatches clearHref="/commands" query={query} what="commands" />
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
				<div className="rounded-lg border">
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead className="pl-4">Type</TableHead>
								<TableHead>Command</TableHead>
								<TableHead>Alias</TableHead>
								<TableHead className="pr-4">Description</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{filtered.map((c) => (
								<TableRow key={c.id}>
									<TableCell className="pl-4">
										<Badge variant="outline">{c.category}</Badge>
									</TableCell>
									<TableCell className="font-mono text-xs">
										<Highlight text={c.command} words={words} />
									</TableCell>
									<TableCell className="text-muted-foreground font-mono text-xs">
										{c.alias ? <Highlight text={c.alias} words={words} /> : "-"}
									</TableCell>
									<TableCell className="pr-4 text-sm whitespace-normal">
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

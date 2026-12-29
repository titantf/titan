import { Badge } from "@hype/ui/components/badge";
import {
	TableBody,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";

import { StackCell, StackTable } from "@/components/admin/kit/stack-table";
import { Highlight } from "@/components/site/highlight";

import type { CommandItem } from "./types";

/**
 * The commands that match. Where the four columns do not fit (a phone, a
 * tablet) every command is a block with its description in full: as a table
 * that ran off the side, what a command does was past the edge of a phone.
 */
export function CommandsList({
	items,
	words,
}: {
	items: readonly CommandItem[];
	/** The searched words, to mark. */
	words: readonly string[];
}) {
	return (
		<div className="rounded-lg bg-tint">
			{/* Set widths: the rows come in while the page loads, and columns
			    as wide as their longest word moved at every new row. */}
			<StackTable
				aria-label="Commands"
				className="@5xl:table-fixed"
				stack="5xl"
			>
				<TableHeader>
					<TableRow>
						<TableHead className="w-48 pl-4">Type</TableHead>
						<TableHead className="w-60">Command</TableHead>
						<TableHead className="w-52">Alias</TableHead>
						<TableHead className="pr-4">Description</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{items.map((c) => (
						<TableRow key={c.id}>
							<StackCell className="pl-4" label="Type">
								<Badge variant="outline">{c.category}</Badge>
							</StackCell>
							<StackCell
								className="wrap-anywhere whitespace-normal font-mono @max-5xl:text-sm text-xs"
								lead
							>
								<Highlight text={c.command} words={words} />
							</StackCell>
							{/* Empty without an alias: a block then leaves it out. */}
							<StackCell
								className="wrap-anywhere whitespace-normal font-mono text-muted-foreground text-xs"
								label="Alias"
							>
								{c.alias ? <Highlight text={c.alias} words={words} /> : null}
							</StackCell>
							<StackCell className="wrap-anywhere @max-5xl:basis-full whitespace-normal pr-4 text-sm">
								<Highlight text={c.description} words={words} />
							</StackCell>
						</TableRow>
					))}
				</TableBody>
			</StackTable>
		</div>
	);
}

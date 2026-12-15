import { filterByWords, searchWords } from "@hype/contracts/search-words";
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

import { Highlight } from "@/components/site/highlight";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";

import type { LawModuleRow } from "./types";

const PATH = "/challenges/law-modules";

/**
 * LAW module list (legacy DataTable, ordered by code), searchable by code,
 * description and special parameters through `?q=`.
 */
export function LawModulesTable({
	modules,
	query,
}: {
	modules: LawModuleRow[];
	query: string;
}) {
	if (modules.length === 0) {
		return (
			<Empty className="border border-dashed">
				<EmptyHeader>
					<EmptyTitle>No modules</EmptyTitle>
					<EmptyDescription>
						No LAW modules have been published yet.
					</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}
	const words = searchWords(query);
	const rows = filterByWords(
		modules,
		query,
		(m) => `${m.code} ${m.description} ${m.special}`
	);
	return (
		<div className="space-y-3">
			<div className="max-w-xl space-y-2">
				<ListSearch
					label="Search LAW modules"
					placeholder="Search modules by code, description or parameter"
				/>
				<SearchSummary
					clearHref={PATH}
					count={rows.length}
					noun={["module", "modules"]}
					query={words.length > 0 ? query : ""}
				/>
			</div>
			{rows.length === 0 ? (
				<NoMatches clearHref={PATH} query={query} what="modules" />
			) : (
				<div className="rounded-lg border">
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead className="w-16">ID</TableHead>
								<TableHead>Code</TableHead>
								<TableHead>Description</TableHead>
								<TableHead>Special parameters</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{rows.map((m) => (
								<TableRow key={m.id}>
									<TableCell className="font-mono text-muted-foreground text-xs">
										{m.legacyId ?? "—"}
									</TableCell>
									<TableCell>
										<code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
											<Highlight text={m.code} words={words} />
										</code>
									</TableCell>
									<TableCell className="whitespace-normal text-sm">
										<Highlight text={m.description} words={words} />
									</TableCell>
									<TableCell className="whitespace-normal text-muted-foreground text-xs">
										<Highlight text={m.special} words={words} />
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</div>
			)}
		</div>
	);
}

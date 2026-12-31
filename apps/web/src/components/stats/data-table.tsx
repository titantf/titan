"use client";

import { ListReset } from "@hype/ui/components/list-reset";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { cn } from "@hype/ui/lib/utils";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import { type ReactNode, useMemo } from "react";
import { RevealEnd, useReveal } from "@/components/site/reveal-end";
import { SearchField } from "@/components/site/search-field";
import { useKeptText } from "@/components/site/use-kept-text";
import { useListRestore } from "@/components/site/use-list-restore";
import { formatNumber } from "@/lib/format";
import { optionalPart } from "@/lib/optional-part";

import { drawnColumns, type FitColumn, fitColumns } from "./data-table-fit";
import { LinkedRow } from "./linked-row";
import { type SortState, useTableSort } from "./use-table-sort";

// A list picker of its own chunk: only tables with a column that has no room
// show it (web bundle budget, #966).
const TableSortMenu = dynamic(() =>
	optionalPart(import("./table-sort-menu").then((m) => m.TableSortMenu))
);

export interface Column<T> extends FitColumn {
	align?: "left" | "right" | "center";
	cell: (row: T, index: number) => ReactNode;
	className?: string;
	/** Sort key; omit for unsortable columns. */
	sort?: (row: T) => number | string | null;
}

/**
 * The button in a column's header. It reaches to the sides of its cell, and
 * for a finger it is 44px high (the row of headers grows with it).
 */
export const HEADER_BUTTON =
	"-mx-2 inline-flex h-6.5 pointer-coarse:h-11 items-center gap-1 px-2 hover:text-foreground";

/** `aria-sort` of a header: only on sortable columns, "none" until sorted. */
export function ariaSort(
	column: { id: string; sort?: unknown },
	sort: SortState
): "ascending" | "descending" | "none" | undefined {
	if (!column.sort) {
		return;
	}
	if (sort?.id !== column.id) {
		return "none";
	}
	return sort.desc ? "descending" : "ascending";
}

/** Polite status line: "12 rows, page 1 of 3". */
export function statusText(rows: number, page: number, pages: number): string {
	const count = `${formatNumber(rows)} ${rows === 1 ? "row" : "rows"}`;
	return pages > 1 ? `${count}, page ${page + 1} of ${pages}` : count;
}

/**
 * Dense client-side table replacing the legacy jQuery DataTables: column
 * sorting (kept for the next visit), optional text filter and an endless
 * reveal of the rows. With a name column (`fit: "name"`) it shows the columns
 * that have room, and a menu sorts by the ones that do not (#2134).
 */
export function DataTable<T>({
	name,
	rows,
	columns,
	rowKey,
	defaultSort,
	pageSize = 50,
	search,
	searchPlaceholder = "Filter…",
	empty = "No data.",
	rowClassName,
	rowHref,
	caption,
	noun = "rows",
}: {
	/** Unique on the site, a-z, 0-9 and dashes: its order is saved under it. */
	name: string;
	rows: T[];
	columns: Column<T>[];
	rowKey: (row: T, index: number) => string;
	defaultSort?: { id: string; desc?: boolean };
	/** Rows revealed at first and with each step. */
	pageSize?: number;
	search?: (row: T) => string;
	searchPlaceholder?: string;
	empty?: ReactNode;
	rowClassName?: (row: T) => string | undefined;
	/**
	 * The page a row opens from anywhere on it. One of its cells has the link
	 * itself (see LinkedRow).
	 */
	rowHref?: (row: T) => Route;
	/** What the table lists (a visually hidden <caption>: its accessible name). */
	caption: string;
	/** What a row is, for "Show more {noun}" and "That's all N {noun}." */
	noun?: string;
}) {
	const { changed, pending, reset, sort, toggle } = useTableSort(
		name,
		columns,
		defaultSort ?? null
	);
	const [query, setQuery] = useKeptText(`table-${name}`);

	const filtered = useMemo(() => {
		const q = query.trim().toLowerCase();
		const base =
			q && search
				? rows.filter((r) => search(r).toLowerCase().includes(q))
				: rows;
		const col = sort ? columns.find((c) => c.id === sort.id) : undefined;
		if (!(col?.sort && sort)) {
			return base;
		}
		const key = col.sort;
		const dir = sort.desc ? -1 : 1;
		return base.toSorted((a, b) => {
			const va = key(a);
			const vb = key(b);
			if (va === vb) {
				return 0;
			}
			if (va === null) {
				return 1;
			}
			if (vb === null) {
				return -1;
			}
			return (va < vb ? -1 : 1) * dir;
		});
	}, [rows, columns, sort, query, search]);

	// A new filter or sort starts again from the first chunk.
	const reveal = useReveal(
		filtered.length,
		pageSize,
		`${query}|${sort?.id}|${sort?.desc}`
	);
	const visible = filtered.slice(0, reveal.shown);
	const fit = fitColumns(columns, sort?.id);
	const drawn = drawnColumns(columns, fit);
	// Back and Forward: as many rows as before, and the same spot.
	useListRestore(
		{
			data: {
				pages: Array.from({ length: Math.ceil(reveal.shown / pageSize) }),
			},
			fetchNextPage: reveal.more,
			hasNextPage: reveal.hasMore,
			isFetchingNextPage: false,
		},
		{ enabled: rows.length > pageSize, id: `table-${name}` }
	);

	const emptyLine = rows.length > 0 ? "Nothing matches that search." : empty;

	return (
		// A container: the columns go by its width, and so does the empty line.
		<div className="@container space-y-2" {...pending}>
			<div
				className={cn(
					"flex flex-wrap items-center gap-2",
					!search && (fit?.menu ?? "hidden")
				)}
			>
				{search ? (
					<SearchField
						className="min-w-40 @sm:max-w-xs flex-1"
						label={searchPlaceholder}
						onChange={setQuery}
						placeholder={searchPlaceholder}
						value={query}
					/>
				) : null}
				{fit && fit.menu !== null ? (
					<TableSortMenu
						className={fit.menu}
						columns={columns}
						defaultId={defaultSort?.id}
						onDefault={reset}
						onSort={toggle}
						sortedId={sort?.id}
					/>
				) : null}
			</div>
			<div className="overflow-x-auto overflow-y-hidden rounded-lg bg-card">
				<Table className="text-[13px]">
					<caption className="sr-only">{caption}</caption>
					<TableHeader>
						<TableRow className="hover:bg-transparent">
							{drawn.map((c) => {
								const active = sort?.id === c.id;
								return (
									<TableHead
										aria-sort={ariaSort(c, sort)}
										className={cn(
											"h-8 whitespace-nowrap px-2 text-xs",
											c.align === "right" && "text-right",
											c.align === "center" && "text-center",
											c.className,
											fit?.cells[c.id]
										)}
										key={c.id}
									>
										{c.sort ? (
											<button
												className={cn(
													HEADER_BUTTON,
													active && "text-foreground"
												)}
												onClick={() => toggle(c.id)}
												type="button"
											>
												{c.header}
												{active && sort?.desc ? (
													<ArrowDownIcon className="size-3" />
												) : null}
												{active && !sort?.desc ? (
													<ArrowUpIcon className="size-3" />
												) : null}
											</button>
										) : (
											c.header
										)}
									</TableHead>
								);
							})}
						</TableRow>
					</TableHeader>
					<TableBody>
						{visible.length === 0 ? (
							<TableRow className="hover:bg-transparent">
								<TableCell
									className="p-0 text-muted-foreground"
									colSpan={drawn.length}
								>
									{/* A wide board scrolls sideways on a phone. The line stays
									    in the part on screen and wraps there, instead of being
									    centred across every column and cut off at the edge. */}
									<div className="sticky left-0 w-[100cqw] max-w-full whitespace-normal text-balance px-4 py-8 text-center">
										{emptyLine}
									</div>
								</TableCell>
							</TableRow>
						) : (
							visible.map((row, i) => {
								const key = rowKey(row, i);
								const className = rowClassName?.(row);
								const cells = drawn.map((c) => (
									<TableCell
										className={cn(
											"whitespace-nowrap px-2 py-1.5 tabular-nums",
											c.align === "right" && "text-right",
											c.align === "center" && "text-center",
											c.className,
											fit?.cells[c.id]
										)}
										key={c.id}
									>
										{c.cell(row, i)}
									</TableCell>
								));
								return rowHref ? (
									<LinkedRow
										className={className}
										href={rowHref(row)}
										key={key}
									>
										{cells}
									</LinkedRow>
								) : (
									<TableRow className={className} key={key}>
										{cells}
									</TableRow>
								);
							})
						)}
					</TableBody>
				</Table>
			</div>
			{/* Under the table, so a click on a header does not move the headers. */}
			<ListReset changed={changed} onReset={reset} />
			{/* Filter / sort changes are announced. */}
			<p aria-atomic="true" className="sr-only" role="status">
				{statusText(filtered.length, 0, 1)}
			</p>
			<RevealEnd noun={noun} reveal={reveal} />
		</div>
	);
}

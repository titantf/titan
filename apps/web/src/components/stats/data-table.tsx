"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { cn } from "@hype/ui/lib/utils";
import { ArrowDownIcon, ArrowUpIcon, SearchIcon } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Num } from "@/components/core/num";
import { formatNumber } from "@/lib/format";

export interface Column<T> {
	align?: "left" | "right" | "center";
	cell: (row: T, index: number) => ReactNode;
	className?: string;
	header: ReactNode;
	id: string;
	/** Sort key; omit for unsortable columns. */
	sort?: (row: T) => number | string | null;
}

type SortState = { id: string; desc?: boolean } | null;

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
 * sorting, optional text filter and pagination.
 */
export function DataTable<T>({
	rows,
	columns,
	rowKey,
	defaultSort,
	pageSize = 50,
	search,
	searchPlaceholder = "Filter…",
	empty = "No data.",
	rowClassName,
	caption,
}: {
	rows: T[];
	columns: Column<T>[];
	rowKey: (row: T, index: number) => string;
	defaultSort?: { id: string; desc?: boolean };
	pageSize?: number;
	search?: (row: T) => string;
	searchPlaceholder?: string;
	empty?: ReactNode;
	rowClassName?: (row: T) => string | undefined;
	/** What the table lists (a visually hidden <caption>: its accessible name). */
	caption: string;
}) {
	const [sort, setSort] = useState(defaultSort ?? null);
	const [query, setQuery] = useState("");
	const [page, setPage] = useState(0);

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

	const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
	const current = Math.min(page, pages - 1);
	const visible = filtered.slice(current * pageSize, (current + 1) * pageSize);

	const toggle = (id: string) => {
		setPage(0);
		setSort((s) => (s?.id === id ? { desc: !s.desc, id } : { desc: true, id }));
	};

	return (
		<div className="space-y-2">
			{search ? (
				<div className="relative max-w-xs">
					<SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
					<Input
						aria-label={searchPlaceholder}
						className="h-8 pl-8"
						onChange={(e) => {
							setQuery(e.target.value);
							setPage(0);
						}}
						placeholder={searchPlaceholder}
						value={query}
					/>
				</div>
			) : null}
			{/* A container, so the empty line below can take the visible width. */}
			<div className="@container overflow-x-auto rounded-lg bg-card">
				<Table className="text-[13px]">
					<caption className="sr-only">{caption}</caption>
					<TableHeader>
						<TableRow className="hover:bg-transparent">
							{columns.map((c) => {
								const active = sort?.id === c.id;
								return (
									<TableHead
										aria-sort={ariaSort(c, sort)}
										className={cn(
											"h-8 whitespace-nowrap px-2 text-xs",
											c.align === "right" && "text-right",
											c.align === "center" && "text-center",
											c.className
										)}
										key={c.id}
									>
										{c.sort ? (
											<button
												className={cn(
													"inline-flex items-center gap-1 hover:text-foreground",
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
									colSpan={columns.length}
								>
									{/* A wide board scrolls sideways on a phone. The line stays
									    in the part on screen and wraps there, instead of being
									    centred across every column and cut off at the edge. */}
									<div className="sticky left-0 w-[100cqw] max-w-full whitespace-normal text-balance px-4 py-8 text-center">
										{empty}
									</div>
								</TableCell>
							</TableRow>
						) : (
							visible.map((row, i) => (
								<TableRow
									className={rowClassName?.(row)}
									key={rowKey(row, current * pageSize + i)}
								>
									{columns.map((c) => (
										<TableCell
											className={cn(
												"whitespace-nowrap px-2 py-1.5 tabular-nums",
												c.align === "right" && "text-right",
												c.align === "center" && "text-center",
												c.className
											)}
											key={c.id}
										>
											{c.cell(row, current * pageSize + i)}
										</TableCell>
									))}
								</TableRow>
							))
						)}
					</TableBody>
				</Table>
			</div>
			{/* Filter / sort / page changes are announced (the visible line
			    below only exists with several pages). */}
			<p aria-atomic="true" className="sr-only" role="status">
				{statusText(filtered.length, current, pages)}
			</p>
			{pages > 1 ? (
				<div className="flex items-center justify-between text-muted-foreground text-xs">
					<span>
						<Num value={filtered.length} /> rows · page {current + 1} of {pages}
					</span>
					<div className="flex gap-1">
						<Button
							disabled={current === 0}
							onClick={() => setPage(current - 1)}
							size="xs"
							variant="outline"
						>
							Previous
						</Button>
						<Button
							disabled={current >= pages - 1}
							onClick={() => setPage(current + 1)}
							size="xs"
							variant="outline"
						>
							Next
						</Button>
					</div>
				</div>
			) : null}
		</div>
	);
}

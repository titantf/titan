"use client";

import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import type { ReactNode } from "react";

import { Pager } from "@/components/core/pager";

/** A column heading; `numeric` right-aligns it, "" is the actions column. */
export interface AdminColumn {
	label: string;
	numeric?: boolean;
}

/**
 * The paged table of both admin tabs: headings from `columns`, one row per
 * item (or the `empty` line across every column), then the pager.
 */
export function AdminTable({
	columns,
	empty,
	rows,
	page,
	pages,
	onPage,
}: {
	columns: AdminColumn[];
	empty: string;
	onPage: (page: number) => void;
	page: number;
	pages: number;
	rows: ReactNode[];
}) {
	return (
		<>
			<Table>
				<TableHeader>
					<TableRow>
						{columns.map((column) => (
							<TableHead
								className={column.numeric ? "text-right" : undefined}
								key={column.label || "actions"}
							>
								{column.label || null}
							</TableHead>
						))}
					</TableRow>
				</TableHeader>
				<TableBody>
					{rows.length ? (
						rows
					) : (
						<TableRow>
							<TableCell
								className="py-8 text-center text-muted-foreground"
								colSpan={columns.length}
							>
								{empty}
							</TableCell>
						</TableRow>
					)}
				</TableBody>
			</Table>
			<Pager className="pt-3" onPage={onPage} page={page} pages={pages} />
		</>
	);
}

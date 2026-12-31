"use client";

import {
	TableBody,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import type { ReactNode } from "react";

import {
	StackTable,
	type StackWidth,
} from "@/components/admin/kit/stack-table";
import { EmptyState } from "@/components/admin/kit/surface";

/** A column heading; `numeric` right-aligns it, "" is the actions column. */
export interface AdminColumn {
	label: string;
	numeric?: boolean;
}

/**
 * The table of the admin tabs: headings from `columns`, one row of StackCells
 * per item, then `end` (the list end of an endless list). Under the `stack`
 * width a row is a block. Without rows, the `empty` line takes its place.
 */
export function AdminTable({
	columns,
	empty,
	rows,
	stack = "5xl",
	end,
}: {
	columns: AdminColumn[];
	empty: string;
	end?: ReactNode;
	rows: ReactNode[];
	stack?: StackWidth;
}) {
	if (rows.length === 0) {
		return (
			<>
				<EmptyState title={empty} />
				{end}
			</>
		);
	}
	return (
		<>
			<StackTable stack={stack}>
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
				<TableBody>{rows}</TableBody>
			</StackTable>
			{end}
		</>
	);
}

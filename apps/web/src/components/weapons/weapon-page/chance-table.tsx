export interface ChanceRow {
	cells: readonly string[];
	label: string;
}

/** Chances side by side: a name, then one column each of `columns`. */
export function ChanceTable({
	caption,
	columns,
	first,
	rows,
}: {
	/** What the table is, for a screen reader. */
	caption: string;
	columns: readonly string[];
	/** The head of the names. */
	first: string;
	rows: readonly ChanceRow[];
}) {
	return (
		<table className="mt-2 w-full text-sm">
			<caption className="sr-only">{caption}</caption>
			<thead>
				<tr className="text-muted-foreground text-xs">
					<th className="py-1.5 pr-2 text-left font-medium" scope="col">
						{first}
					</th>
					{columns.map((column) => (
						<th
							className="py-1.5 pl-2 text-right font-medium"
							key={column}
							scope="col"
						>
							{column}
						</th>
					))}
				</tr>
			</thead>
			<tbody className="divide-y divide-border">
				{rows.map(({ cells, label }) => (
					<tr key={label}>
						<th className="py-2 pr-2 text-left font-normal" scope="row">
							{label}
						</th>
						{columns.map((column, at) => (
							<td
								className="py-2 pl-2 text-right font-medium tabular-nums"
								key={column}
							>
								{cells[at]}
							</td>
						))}
					</tr>
				))}
			</tbody>
		</table>
	);
}

import type { SubmissionRow } from "@hype/contracts/support";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import type { Route } from "next";
import Link from "next/link";
import { ViewerDate } from "@/components/core/viewer-date";
import { TicketStatusBadge } from "./status-badge";

/** What the row is, and the way to its ticket. */
function TypeCell({ item: r }: { item: SubmissionRow }) {
	return (
		<TableCell className="relative w-full max-w-0">
			{r.ticketNumber ? (
				// On a phone the whole cell opens the ticket.
				<Link
					className="block truncate font-medium hover:underline max-sm:whitespace-normal max-sm:break-words max-sm:after:absolute max-sm:after:inset-0"
					href={`/tickets/${r.ticketNumber}` as Route}
				>
					{r.type}
				</Link>
			) : (
				<span className="block truncate max-sm:whitespace-normal max-sm:break-words">
					{r.type}
				</span>
			)}
			{/* Phones have no Date column: the date gets its own line. */}
			<ViewerDate
				at={r.createdAt}
				className="block text-muted-foreground text-xs sm:hidden"
			/>
		</TableCell>
	);
}

/** "My Reports" / "My Applications" / "My Sponsorships". */
export function SubmissionTable({
	items,
	empty,
}: {
	items: SubmissionRow[];
	empty: string;
}) {
	if (items.length === 0) {
		return (
			<p className="rounded-2xl bg-card p-5 text-muted-foreground text-sm">
				{empty}
			</p>
		);
	}
	return (
		<div className="overflow-hidden rounded-2xl bg-card">
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead className="w-20">Ticket</TableHead>
						<TableHead>Type</TableHead>
						<TableHead className="hidden sm:table-cell">Date</TableHead>
						<TableHead className="text-right">Status</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{items.map((r) => (
						<TableRow key={r.id}>
							<TableCell className="text-muted-foreground text-xs tabular-nums">
								{r.ticketNumber ? `#${r.ticketNumber}` : "—"}
							</TableCell>
							<TypeCell item={r} />
							<TableCell className="hidden text-muted-foreground text-xs sm:table-cell">
								<ViewerDate at={r.createdAt} />
							</TableCell>
							<TableCell className="text-right">
								<TicketStatusBadge label={r.statusLabel} status={r.status} />
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</div>
	);
}

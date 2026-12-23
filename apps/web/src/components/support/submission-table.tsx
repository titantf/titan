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

/** "My Reports" / "My Applications" / "My Sponsorships" (ID links to the ticket). */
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
							<TableCell className="text-xs tabular-nums">
								{r.ticketNumber ? (
									<Link
										className="hover:underline"
										href={`/tickets/${r.ticketNumber}` as Route}
									>
										#{r.ticketNumber}
									</Link>
								) : (
									"—"
								)}
							</TableCell>
							<TableCell className="max-w-0 truncate">{r.type}</TableCell>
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

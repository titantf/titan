import type { TicketListItem } from "@hype/contracts/support";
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
import { Highlight } from "@/components/site/highlight";
import { RelativeTime } from "@/components/site/relative-time";
import { PersonAvatar } from "./person-chip";
import { TicketStatusBadge } from "./status-badge";

/** Ticket list table (user & staff). */
export function TicketTable({
	items,
	hrefFor,
	showOwner = false,
	words = [],
}: {
	items: TicketListItem[];
	hrefFor: (n: number) => string;
	showOwner?: boolean;
	/** Searched words to mark in the number, subject, category and owner. */
	words?: readonly string[];
}) {
	return (
		<div className="overflow-hidden rounded-2xl bg-card">
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead className="w-20">Ticket</TableHead>
						<TableHead>Subject</TableHead>
						{showOwner ? (
							<TableHead className="hidden md:table-cell">User</TableHead>
						) : null}
						<TableHead className="hidden sm:table-cell">Submitted</TableHead>
						<TableHead className="text-right">Status</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{items.map((t) => (
						<TableRow className={t.status === 0 ? "opacity-70" : ""} key={t.id}>
							<TableCell className="text-muted-foreground text-xs tabular-nums">
								<Highlight text={`#${t.number}`} words={words} />
							</TableCell>
							<TableCell className="max-w-0">
								<Link
									className="block truncate font-medium hover:underline"
									href={hrefFor(t.number) as Route}
								>
									<Highlight text={t.subject} words={words} />
								</Link>
								<span className="text-muted-foreground text-xs">
									<Highlight text={t.category} words={words} />
									{t.replyCount > 0 ? ` · ${t.replyCount} replies` : ""}
								</span>
							</TableCell>
							{showOwner && t.owner ? (
								<TableCell className="hidden md:table-cell">
									<div className="flex items-center gap-2">
										<PersonAvatar className="size-5" person={t.owner} />
										<span className="truncate text-xs">
											<Highlight text={t.owner.name} words={words} />
										</span>
									</div>
								</TableCell>
							) : null}
							<TableCell className="hidden text-muted-foreground text-xs sm:table-cell">
								<RelativeTime date={t.createdAt} />
							</TableCell>
							<TableCell className="text-right">
								<TicketStatusBadge label={t.statusLabel} status={t.status} />
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</div>
	);
}

import type { InvoiceRow } from "@hype/contracts/support";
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
import { formatDate, usd } from "./format";
import { PersonAvatar } from "./person-chip";
import { InvoiceStateBadge, InvoiceStatusBadge } from "./status-badge";

/** Invoices: #, Bill For, Issue Date, Paid On, Total, Status (+ actions). */
export function InvoiceTable({
	items,
	hrefFor,
	showState = false,
	showOwner = false,
	words = [],
}: {
	items: InvoiceRow[];
	hrefFor: (n: number) => string;
	/** Server page shows Paid / Expired / Due instead of the raw status. */
	showState?: boolean;
	showOwner?: boolean;
	/** Searched words, marked in the number, description and sponsor. */
	words?: readonly string[];
}) {
	return (
		<div className="overflow-hidden rounded-lg border">
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead className="w-20">#</TableHead>
						<TableHead>Bill for</TableHead>
						{showOwner ? (
							<TableHead className="hidden md:table-cell">Sponsor</TableHead>
						) : null}
						<TableHead className="hidden sm:table-cell">Issued</TableHead>
						<TableHead className="hidden sm:table-cell">Paid on</TableHead>
						<TableHead className="text-right">Total</TableHead>
						<TableHead className="text-right">Status</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{items.map((i) => (
						<TableRow key={i.id}>
							<TableCell className="font-mono text-xs">
								<Link
									className="hover:underline"
									href={hrefFor(i.number) as Route}
								>
									<Highlight text={`#${i.number}`} words={words} />
								</Link>
							</TableCell>
							<TableCell className="max-w-0 truncate">
								<Highlight text={i.description} words={words} />
							</TableCell>
							{showOwner && i.owner ? (
								<TableCell className="hidden md:table-cell">
									<div className="flex items-center gap-2">
										<PersonAvatar className="size-5" person={i.owner} />
										<span className="truncate text-xs">
											<Highlight text={i.owner.name} words={words} />
										</span>
									</div>
								</TableCell>
							) : null}
							<TableCell className="text-muted-foreground hidden text-xs sm:table-cell">
								{formatDate(i.issuedAt)}
							</TableCell>
							<TableCell className="text-muted-foreground hidden text-xs sm:table-cell">
								{i.paidAt ? formatDate(i.paidAt) : "—"}
							</TableCell>
							<TableCell className="text-right font-mono text-xs">
								{usd(i.priceCents)}
							</TableCell>
							<TableCell className="text-right">
								{showState ? (
									<InvoiceStateBadge state={i.state} />
								) : (
									<InvoiceStatusBadge status={i.status} />
								)}
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</div>
	);
}

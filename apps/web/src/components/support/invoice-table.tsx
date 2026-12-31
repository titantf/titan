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

import { StaffTime } from "@/components/admin/kit/staff-time";
import { ViewerDate } from "@/components/core/viewer-date";
import { Highlight } from "@/components/site/highlight";
import { usd } from "./format";
import { StaffPersonLine } from "./person-chip";
import { InvoiceStateBadge, InvoiceStatusBadge } from "./status-badge";

/** Staff read their own date style, as on every page of the console. */
function InvoiceDate({ at, staff }: { at: string; staff: boolean }) {
	return staff ? (
		<StaffTime date={at} dateOnly line relative={false} />
	) : (
		<ViewerDate at={at} />
	);
}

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
	if (items.length === 0) {
		return (
			<p className="rounded-lg bg-tint p-6 text-center text-muted-foreground text-sm">
				There are no invoices yet.
			</p>
		);
	}
	return (
		<div className="overflow-hidden rounded-lg bg-tint">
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
							<TableCell className="text-xs tabular-nums">
								<Link
									className="hover:underline"
									href={hrefFor(i.number) as Route}
								>
									<Highlight text={`#${i.number}`} words={words} />
								</Link>
							</TableCell>
							<TableCell className="w-full max-w-0 truncate max-sm:whitespace-normal">
								<Highlight text={i.description} words={words} />
							</TableCell>
							{showOwner && i.owner ? (
								<TableCell className="hidden md:table-cell">
									<StaffPersonLine person={i.owner}>
										<Highlight text={i.owner.name} words={words} />
									</StaffPersonLine>
								</TableCell>
							) : null}
							<TableCell className="hidden text-muted-foreground text-xs sm:table-cell">
								<InvoiceDate at={i.issuedAt} staff={showOwner} />
							</TableCell>
							<TableCell className="hidden text-muted-foreground text-xs sm:table-cell">
								{i.paidAt ? (
									<InvoiceDate at={i.paidAt} staff={showOwner} />
								) : (
									"—"
								)}
							</TableCell>
							<TableCell className="text-right text-xs tabular-nums">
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

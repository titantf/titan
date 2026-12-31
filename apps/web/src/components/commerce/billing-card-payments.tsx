import { Badge } from "@hype/ui/components/badge";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import Link from "next/link";

import { ViewerDate } from "@/components/core/viewer-date";

import { BillingSection } from "./billing-section";
import { checkoutName, checkoutPath, paymentStatus } from "./checkout-text";
import { formatUsd } from "./format";
import type { BillingHistory } from "./types";

/**
 * Card payments on /billing: what was paid and whether it was delivered, and
 * over those the checkouts whose payment has not reached us yet.
 */
export function BillingCardPayments({
	payments,
	waiting = [],
}: {
	payments: BillingHistory["payments"];
	/** Missing from an API older than this page. */
	waiting?: BillingHistory["waitingCheckouts"];
}) {
	const undelivered = payments.some((p) => p.status === "failed");
	return (
		<BillingSection empty="No card payments yet." title="Card payments">
			{payments.length + waiting.length > 0 ? (
				<>
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead>Product</TableHead>
								<TableHead>Date</TableHead>
								<TableHead className="text-right">Total</TableHead>
								<TableHead className="text-right">Status</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{waiting.map((checkout) => (
								<TableRow key={checkout.checkoutId}>
									<TableCell>
										<Link
											className="underline"
											href={checkoutPath(checkout.checkoutId)}
										>
											{checkoutName(checkout.slug)}
										</Link>
									</TableCell>
									<TableCell>
										<ViewerDate at={checkout.createdAt} />
									</TableCell>
									<TableCell />
									<TableCell className="text-right">
										<Badge variant="outline">Waiting</Badge>
									</TableCell>
								</TableRow>
							))}
							{payments.map((p) => {
								const status = paymentStatus(p);
								return (
									<TableRow key={p.id}>
										<TableCell>{p.productName || p.slug}</TableCell>
										<TableCell>
											<ViewerDate at={p.createdAt} />
										</TableCell>
										<TableCell className="text-right tabular-nums">
											{formatUsd(p.amountCents, p.currency)}
										</TableCell>
										<TableCell className="text-right">
											<Badge variant={status.variant}>{status.label}</Badge>
										</TableCell>
									</TableRow>
								);
							})}
						</TableBody>
					</Table>
					{waiting.length > 0 ? (
						<p className="p-3 text-muted-foreground text-sm">
							Waiting: the card payment is not confirmed yet. If you closed the
							payment page without paying, nothing was charged.
						</p>
					) : null}
					{undelivered ? (
						<p className="p-3 text-muted-foreground text-sm">
							Not delivered: staff have been told. If you hear nothing,{" "}
							<Link className="underline" href="/tickets/new">
								open a ticket
							</Link>
							.
						</p>
					) : null}
				</>
			) : null}
		</BillingSection>
	);
}

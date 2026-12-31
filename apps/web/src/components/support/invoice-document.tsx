import type { InvoiceView } from "@hype/contracts/support";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { cn } from "@hype/ui/lib/utils";
import { ViewerDate } from "@/components/core/viewer-date";
import { LogoMark } from "@/components/site/logo";
import { gatewayName, usd } from "./format";

/**
 * Columns with no room on a phone: there the first column says it in small
 * lines. On paper the columns always show.
 */
const WIDE = "hidden md:table-cell print:table-cell";
const PHONE_LINE = "text-muted-foreground text-xs md:hidden print:hidden";

/** Invoice body shared by the invoice page and its print view. */
export function InvoiceDocument({ view }: { view: InvoiceView }) {
	const { invoice, owner, transaction } = view;
	return (
		<div className="space-y-6">
			<div className="flex flex-wrap items-start justify-between gap-4">
				<div className="flex items-center gap-3">
					<LogoMark className="size-12" small />
					<div>
						<div className="font-semibold text-lg tracking-tight">titan.tf</div>
						<div className="text-muted-foreground text-xs">
							Sponsored Servers
						</div>
					</div>
				</div>
				<div className="text-right text-sm">
					<div className="tabular-nums">Invoice #{invoice.number}</div>
					<div className="text-muted-foreground">
						Issued <ViewerDate at={invoice.issuedAt} />
					</div>
				</div>
			</div>
			<div className="text-sm">
				<div className="text-muted-foreground text-xs uppercase tracking-wide">
					Invoice to
				</div>
				<div className="font-medium">{owner.name}</div>
			</div>
			<div className="overflow-hidden rounded-lg border">
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead className={WIDE}>Item ID</TableHead>
							<TableHead>Description</TableHead>
							<TableHead className={cn(WIDE, "text-right")}>Price</TableHead>
							<TableHead className={cn(WIDE, "text-right")}>Qty</TableHead>
							<TableHead className="text-right">Amount</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						<TableRow>
							<TableCell className={cn(WIDE, "text-xs tabular-nums")}>
								{invoice.itemId}
							</TableCell>
							<TableCell className="max-md:whitespace-normal">
								{invoice.description}
								<div className={cn(PHONE_LINE, "break-all")}>
									{invoice.itemId}
								</div>
								<div className={cn(PHONE_LINE, "tabular-nums")}>
									{invoice.qty} × {usd(invoice.priceCents)}
								</div>
							</TableCell>
							<TableCell className={cn(WIDE, "text-right tabular-nums")}>
								{usd(invoice.priceCents)}
							</TableCell>
							<TableCell className={cn(WIDE, "text-right")}>
								{invoice.qty}
							</TableCell>
							<TableCell className="text-right tabular-nums">
								{usd(invoice.totals.subtotalCents)}
							</TableCell>
						</TableRow>
					</TableBody>
				</Table>
			</div>
			<dl className="ml-auto grid w-full max-w-xs grid-cols-2 gap-y-1 text-sm">
				<dt className="text-muted-foreground">Subtotal</dt>
				<dd className="text-right tabular-nums">
					{usd(invoice.totals.subtotalCents)}
				</dd>
				<dt className="text-muted-foreground">Processing fee</dt>
				<dd className="text-right tabular-nums">
					{usd(invoice.totals.feeCents)}
				</dd>
				<dt className="text-muted-foreground">Tax</dt>
				<dd className="text-right tabular-nums">
					{usd(invoice.totals.taxCents)}
				</dd>
				<dt className="border-t pt-1 font-medium">Grand total</dt>
				<dd className="border-t pt-1 text-right font-medium tabular-nums">
					{usd(invoice.totals.totalCents)}
				</dd>
			</dl>
			{transaction ? (
				<div className="space-y-2">
					<h3 className="font-medium text-sm">Transactions</h3>
					<div className="overflow-hidden rounded-lg border">
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead>Date</TableHead>
									<TableHead className={WIDE}>Transaction ID</TableHead>
									<TableHead className={WIDE}>Gateway</TableHead>
									<TableHead className="text-right">Amount</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								<TableRow>
									<TableCell className="max-md:whitespace-normal">
										<ViewerDate at={transaction.date} format="time" />
										<div className={cn(PHONE_LINE, "break-all")}>
											{transaction.id}
										</div>
										<div className={PHONE_LINE}>
											{gatewayName(transaction.gateway)}
										</div>
									</TableCell>
									<TableCell className={cn(WIDE, "text-xs tabular-nums")}>
										{transaction.id}
									</TableCell>
									<TableCell className={WIDE}>
										{gatewayName(transaction.gateway)}
									</TableCell>
									<TableCell className="text-right">
										{transaction.amount}
									</TableCell>
								</TableRow>
							</TableBody>
						</Table>
					</div>
				</div>
			) : null}
			<p className="text-muted-foreground text-xs">
				All monetary values displayed are in US dollars.
			</p>
		</div>
	);
}

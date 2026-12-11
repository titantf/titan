import type { InvoiceView } from "@hype/contracts/support";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { LogoMark } from "@/components/site/logo";
import { formatDate, formatDateTime, usd } from "./format";

/** Invoice body shared by the invoice page and its print view. */
export function InvoiceDocument({ view }: { view: InvoiceView }) {
	const { invoice, owner, transaction } = view;
	return (
		<div className="space-y-6">
			<div className="flex flex-wrap items-start justify-between gap-4">
				<div className="flex items-center gap-3">
					<LogoMark className="size-12" small />
					<div>
						<div className="text-lg font-semibold tracking-tight">titan.tf</div>
						<div className="text-muted-foreground text-xs">
							Sponsored Servers
						</div>
					</div>
				</div>
				<div className="text-right text-sm">
					<div className="font-mono">Invoice #{invoice.number}</div>
					<div className="text-muted-foreground">
						Issued {formatDate(invoice.issuedAt)}
					</div>
				</div>
			</div>
			<div className="text-sm">
				<div className="text-muted-foreground text-xs tracking-wide uppercase">
					Invoice to
				</div>
				<div className="font-medium">{owner.name}</div>
			</div>
			<div className="overflow-hidden rounded-lg border">
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead>Item ID</TableHead>
							<TableHead>Description</TableHead>
							<TableHead className="text-right">Price</TableHead>
							<TableHead className="text-right">Qty</TableHead>
							<TableHead className="text-right">Amount</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						<TableRow>
							<TableCell className="font-mono text-xs">
								{invoice.itemId}
							</TableCell>
							<TableCell>{invoice.description}</TableCell>
							<TableCell className="text-right font-mono">
								{usd(invoice.priceCents)}
							</TableCell>
							<TableCell className="text-right">{invoice.qty}</TableCell>
							<TableCell className="text-right font-mono">
								{usd(invoice.totals.subtotalCents)}
							</TableCell>
						</TableRow>
					</TableBody>
				</Table>
			</div>
			<dl className="ml-auto grid w-full max-w-xs grid-cols-2 gap-y-1 text-sm">
				<dt className="text-muted-foreground">Subtotal</dt>
				<dd className="text-right font-mono">
					{usd(invoice.totals.subtotalCents)}
				</dd>
				<dt className="text-muted-foreground">Processing fee</dt>
				<dd className="text-right font-mono">{usd(invoice.totals.feeCents)}</dd>
				<dt className="text-muted-foreground">Tax</dt>
				<dd className="text-right font-mono">{usd(invoice.totals.taxCents)}</dd>
				<dt className="border-t pt-1 font-medium">Grand total</dt>
				<dd className="border-t pt-1 text-right font-mono font-medium">
					{usd(invoice.totals.totalCents)}
				</dd>
			</dl>
			{transaction ? (
				<div className="space-y-2">
					<h3 className="text-sm font-medium">Transactions</h3>
					<div className="overflow-hidden rounded-lg border">
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead>Date</TableHead>
									<TableHead>Transaction ID</TableHead>
									<TableHead>Gateway</TableHead>
									<TableHead className="text-right">Amount</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								<TableRow>
									<TableCell>{formatDateTime(transaction.date)}</TableCell>
									<TableCell className="font-mono text-xs">
										{transaction.id}
									</TableCell>
									<TableCell>{transaction.gateway}</TableCell>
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

import type { InvoiceView } from "@hype/contracts/support";
import { buttonVariants } from "@hype/ui/components/button";
import { Card, CardContent } from "@hype/ui/components/card";
import { PencilIcon, PrinterIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { InvoiceDocument } from "@/components/support/invoice-document";
import { PayWith } from "@/components/support/pay-options";
import { load } from "@/components/support/server-api";
import { StatusBadge } from "@/components/support/status-badge";

export async function generateMetadata({
	params,
}: {
	params: Promise<{ number: string }>;
}): Promise<Metadata> {
	const n = Number.parseInt((await params).number, 10);
	return { title: n > 0 ? `Invoice #${n}` : "Invoice" };
}

const DISPLAY = {
	expired: { label: "Expired", tone: "muted" },
	paid: { label: "Paid", tone: "positive" },
	unpaid: { label: "Unpaid", tone: "negative" },
} as const;

export default async function InvoicePage({
	params,
}: {
	params: Promise<{ number: string }>;
}) {
	const n = Number.parseInt((await params).number, 10);
	if (!(n > 0)) {
		notFound();
	}
	const res = await load<InvoiceView>(`/api/support/startups/invoices/${n}`);
	if (!res.ok && res.status === 404) {
		notFound();
	}
	if (!res.ok) {
		return (
			<PageContainer>
				<SignInRequired description="Sign in with Steam to view this invoice." />
			</PageContainer>
		);
	}
	const view = res.data;
	const display = DISPLAY[view.display];
	return (
		<PageContainer className="max-w-4xl">
			<BackLink
				className="mb-3"
				href={view.canEdit ? "/admin/support/invoices" : "/startups/billing"}
			>
				{view.canEdit ? "All invoices" : "Server invoices"}
			</BackLink>
			<PageHeader
				actions={
					<>
						{view.canEdit ? (
							<Link
								className={buttonVariants({ size: "sm", variant: "outline" })}
								href={`/admin/support/invoices/${n}` as Route}
							>
								<PencilIcon /> Edit
							</Link>
						) : null}
						<Link
							className={buttonVariants({ size: "sm", variant: "outline" })}
							href={`/startups/invoices/${n}/print` as Route}
							target="_blank"
						>
							<PrinterIcon /> Print
						</Link>
					</>
				}
				description={<StatusBadge label={display.label} tone={display.tone} />}
				title={`Invoice #${n}`}
			/>
			{view.pay ? (
				<Card className="mb-4" size="sm">
					<CardContent className="flex flex-wrap items-start justify-between gap-3">
						<p className="max-w-md text-muted-foreground text-sm">
							This invoice is unpaid. Pay via PayPal (USD) or a Steam trade
							offer
							{view.pay.keys
								? ` (${view.pay.keys} Mann Co. Supply Crate Keys)`
								: ""}
							. Unpaid invoices expire 10 days after they are issued.
						</p>
						<PayWith invoiceNumber={n} pay={view.pay} />
					</CardContent>
				</Card>
			) : null}
			<Card>
				<CardContent>
					<InvoiceDocument view={view} />
				</CardContent>
			</Card>
		</PageContainer>
	);
}

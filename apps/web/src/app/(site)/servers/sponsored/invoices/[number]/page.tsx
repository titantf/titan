import type { InvoiceView } from "@hype/contracts/support";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { buttonVariants } from "@hype/ui/components/button";
import { Card, CardContent } from "@hype/ui/components/card";
import { CheckCircleIcon, PencilIcon, PrinterIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ViewerDate } from "@/components/core/viewer-date";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { RootAccessBar } from "@/components/site/root-access-bar";
import { SignInRequired } from "@/components/site/sign-in-required";
import { InvoiceDocument } from "@/components/support/invoice-document";
import { PayWith } from "@/components/support/pay-options";
import { load } from "@/components/support/server-api";
import { StatusBadge } from "@/components/support/status-badge";
import { NOINDEX } from "@/lib/seo";

export async function generateMetadata({
	params,
}: {
	params: Promise<{ number: string }>;
}): Promise<Metadata> {
	const n = Number.parseInt((await params).number, 10);
	return { ...NOINDEX, title: n > 0 ? `Invoice #${n}` : "Invoice" };
}

const DISPLAY = {
	expired: { label: "Expired", tone: "muted" },
	paid: { label: "Paid", tone: "positive" },
	unpaid: { label: "Unpaid", tone: "negative" },
} as const;

/** By when an unpaid invoice must be paid, on the viewer's clock. */
function PayBy({ at }: { at: string | null }) {
	return at ? (
		<>
			by <ViewerDate at={at} format="time" />
		</>
	) : (
		"within 10 days"
	);
}

export default async function InvoicePage({
	params,
	searchParams,
}: {
	params: Promise<{ number: string }>;
	/** `created`: the order form just opened it (#2065). */
	searchParams: Promise<{ created?: string }>;
}) {
	const [{ number }, { created }] = await Promise.all([params, searchParams]);
	const n = Number.parseInt(number, 10);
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
				href={
					view.canEdit
						? "/admin/support/invoices"
						: "/servers/sponsored/billing"
				}
			>
				{view.canEdit ? "All invoices" : "Server invoices"}
			</BackLink>
			{view.access === "root" ? (
				<RootAccessBar owner={view.owner} readOnly />
			) : null}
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
							href={`/servers/sponsored/invoices/${n}/print` as Route}
						>
							<PrinterIcon /> Print
						</Link>
					</>
				}
				description={<StatusBadge label={display.label} tone={display.tone} />}
				title={`Invoice #${n}`}
			/>
			{created && view.pay ? (
				<Alert className="mb-4">
					<CheckCircleIcon />
					<AlertTitle>Your order has been placed.</AlertTitle>
					<AlertDescription>
						Pay this invoice <PayBy at={view.payBy} /> or the order is
						cancelled. Payment status may take up to 24 hours to update. A
						support ticket was opened for your order.
					</AlertDescription>
				</Alert>
			) : null}
			{view.pay ? (
				<Card className="mb-4" size="sm">
					<CardContent className="flex flex-wrap items-start justify-between gap-3">
						<p className="max-w-md text-muted-foreground text-sm">
							This invoice is unpaid. Pay via PayPal (USD) or a Steam trade
							offer
							{view.pay.keys
								? ` (${view.pay.keys} Mann Co. Supply Crate Keys)`
								: ""}
							. Pay it <PayBy at={view.payBy} />, or it expires.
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

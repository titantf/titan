import type { CursorPage } from "@hype/contracts/pagination";
import type { InvoiceRow } from "@hype/contracts/support";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { buttonVariants } from "@hype/ui/components/button";
import { CheckCircleIcon, PlusIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { MyInvoiceList } from "@/components/support/cursor-list";
import { load } from "@/components/support/server-api";
import { SupportTabs } from "@/components/support/support-tabs";
import { privateMetadata } from "@/lib/seo";

export const metadata: Metadata = privateMetadata({
	description: "Invoices for your sponsored Titan servers.",
	path: "/servers/sponsored/billing",
	title: "Server invoices",
});

export default async function BillingPage({
	searchParams,
}: {
	searchParams: Promise<{ created?: string }>;
}) {
	const { created } = await searchParams;
	const res = await load<CursorPage<InvoiceRow>>(
		"/api/support/startups/invoices"
	);
	return (
		<PageContainer>
			<SupportTabs />
			<PageHeader
				description="Invoices for your sponsored servers."
				title="Server invoices"
			/>
			{created ? (
				<Alert className="mb-4">
					<CheckCircleIcon />
					<AlertTitle>Your order has been placed.</AlertTitle>
					<AlertDescription>
						Pay the invoice within 10 days or the order is cancelled. Payment
						status may take up to 24 hours to update. A support ticket was
						opened for your order.
					</AlertDescription>
				</Alert>
			) : null}
			{res.ok ? null : (
				<SignInRequired description="Sign in with Steam to view your invoices." />
			)}
			{res.ok ? (
				<MyInvoiceList
					emptyAction={
						<Link
							className={buttonVariants({ size: "sm" })}
							href="/servers/sponsored/order"
						>
							<PlusIcon /> Order
						</Link>
					}
					initial={res.data}
				/>
			) : null}
		</PageContainer>
	);
}

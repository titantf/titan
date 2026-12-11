import type { SponsoredServer } from "@hype/contracts/support";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { InvoiceForm } from "@/components/support/invoice-form";
import { load } from "@/components/support/server-api";
import { StaffDenied } from "@/components/support/staff-denied";

export const metadata: Metadata = { title: "New Invoice" };

export default async function NewInvoicePage() {
	const res = await load<{ items: SponsoredServer[] }>(
		"/api/support/admin/startups/orders",
		{ limit: 100, status: "active" }
	);
	let body: ReactNode;
	if (!res.ok) {
		body = <StaffDenied status={res.status} />;
	} else if (res.data.items.length === 0) {
		body = (
			<p className="text-muted-foreground rounded-lg border border-dashed p-4 text-sm">
				There are no active sponsored servers.
			</p>
		);
	} else {
		body = <InvoiceForm orders={res.data.items} />;
	}
	return (
		<PageContainer className="max-w-3xl">
			<PageHeader
				description="The sponsor is notified when the invoice is issued."
				title="New Invoice"
			/>
			{body}
		</PageContainer>
	);
}

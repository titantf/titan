import type {
	InvoiceRow,
	Person,
	SponsoredServer,
} from "@hype/contracts/support";
import { buttonVariants } from "@hype/ui/components/button";
import { Card, CardContent } from "@hype/ui/components/card";
import { ArrowLeftIcon, ExternalLinkIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { InvoiceForm } from "@/components/support/invoice-form";
import { PersonChip } from "@/components/support/person-chip";
import { load } from "@/components/support/server-api";
import { StaffDenied } from "@/components/support/staff-denied";
import { ServerStatusBadge } from "@/components/support/status-badge";

export const metadata: Metadata = { title: "Edit Invoice" };

export default async function EditInvoicePage({
	params,
}: {
	params: Promise<{ number: string }>;
}) {
	const n = Number.parseInt((await params).number, 10);
	if (!(n > 0)) {
		notFound();
	}
	const res = await load<{
		invoice: InvoiceRow;
		order: SponsoredServer | null;
		owner: Person;
	}>(`/api/support/admin/startups/invoices/${n}`);
	if (!res.ok && res.status === 404) {
		notFound();
	}
	return (
		<PageContainer className="max-w-3xl">
			<Link
				className={buttonVariants({
					className: "mb-3 -ml-2",
					size: "sm",
					variant: "ghost",
				})}
				href="/admin/support/invoices"
			>
				<ArrowLeftIcon /> Invoices
			</Link>
			{res.ok ? (
				<>
					<PageHeader
						actions={
							<Link
								className={buttonVariants({ size: "sm", variant: "outline" })}
								href={`/startups/invoices/${n}` as Route}
							>
								<ExternalLinkIcon /> View invoice
							</Link>
						}
						title={`Invoice #${n}`}
					/>
					<Card className="mb-6" size="sm">
						<CardContent className="flex flex-wrap items-center justify-between gap-3">
							<PersonChip person={res.data.owner} />
							{res.data.order ? (
								<Link
									className="text-right text-sm hover:underline"
									href={`/startups/servers/${res.data.order.number}` as Route}
								>
									<div className="flex items-center justify-end gap-2 font-medium">
										{res.data.order.gamemode}
										<ServerStatusBadge status={res.data.order.status} />
									</div>
									<div className="text-muted-foreground text-xs">
										#{res.data.order.number} ·{" "}
										{res.data.order.hostname || "no host"} ·{" "}
										{res.data.order.region}
									</div>
								</Link>
							) : null}
						</CardContent>
					</Card>
					<InvoiceForm invoice={res.data.invoice} />
				</>
			) : (
				<StaffDenied status={res.status} />
			)}
		</PageContainer>
	);
}

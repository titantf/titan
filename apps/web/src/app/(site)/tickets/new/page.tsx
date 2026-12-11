import type { TicketCategoryGroup } from "@hype/contracts/support";
import { Alert, AlertDescription } from "@hype/ui/components/alert";
import { InfoIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { NewTicketForm } from "@/components/support/new-ticket-form";
import { SupportTabs } from "@/components/support/support-tabs";
import { apiGet } from "@/lib/api";

export const metadata: Metadata = { title: "New Ticket" };

export default async function NewTicketPage() {
	const meta = await apiGet<{ ticketCategories: TicketCategoryGroup[] }>(
		"/api/support/meta"
	);
	return (
		<PageContainer className="max-w-3xl">
			<SupportTabs />
			<PageHeader
				description="Describe the issue in detail. Include evidence where appropriate."
				title="New Ticket"
			/>
			<Alert className="mb-4">
				<InfoIcon />
				<AlertDescription>
					Are you reporting something? Use the{" "}
					<Link className="underline" href="/support/report">
						reporting tool
					</Link>{" "}
					instead: it comes with step-by-step guidelines on collecting evidence.
				</AlertDescription>
			</Alert>
			<NewTicketForm groups={meta.ticketCategories} />
		</PageContainer>
	);
}

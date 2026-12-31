import type { TicketCategoryGroup } from "@hype/contracts/support";
import { Alert, AlertDescription } from "@hype/ui/components/alert";
import { InfoIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { NewTicketForm } from "@/components/support/new-ticket-form";
import { SupportTabs } from "@/components/support/support-tabs";
import { apiGet } from "@/lib/api";
import { sectionImage } from "@/lib/og/sections";
import { privateMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

export const metadata: Metadata = privateMetadata({
	description: "Ask the Titan staff for help. They answer you on the ticket.",
	image: sectionImage("support"),
	path: "/tickets/new",
	title: "New ticket",
});

export default async function NewTicketPage() {
	const [me, meta] = await Promise.all([
		getMe(),
		apiGet<{ ticketCategories: TicketCategoryGroup[] }>("/api/support/meta"),
	]);
	return (
		<PageContainer className="max-w-3xl">
			<SupportTabs />
			<PageHeader
				description="Describe the issue in detail. Include evidence where appropriate."
				title="New ticket"
			/>
			<Alert className="mb-4">
				<InfoIcon />
				<AlertDescription>
					Are you reporting something? Use the{" "}
					<Link className="underline" href="/support/report">
						reporting tool
					</Link>{" "}
					instead: it comes with step-by-step guidelines on collecting evidence.
					Were you banned? Appeal on the{" "}
					<Link className="underline" href="/banned">
						ban page
					</Link>
					.
				</AlertDescription>
			</Alert>
			{me ? (
				<NewTicketForm groups={meta.ticketCategories} userId={me.user.id} />
			) : (
				<SignInRequired
					action="open a ticket"
					callbackURL="/tickets/new"
					description="Staff answer on the ticket, so it needs your account."
				/>
			)}
		</PageContainer>
	);
}

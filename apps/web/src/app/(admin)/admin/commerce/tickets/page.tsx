import { hasRole, type Role } from "@hype/auth/role-rank";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { TicketSettingsForm } from "@/components/admin/commerce/ticket-settings-form";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: "Reward tickets" };

/** Reward tickets: earn rates and the Titan+ price (admin+). */
export default async function TicketSettingsPage() {
	const me = await getMe();
	if (!(me && hasRole(me.user.role as Role, "admin"))) {
		notFound();
	}
	return (
		<PageContainer className="max-w-3xl">
			<PageHeader
				description="Players earn tickets when staff approve their reports and accept their workshop items, and spend them only on Titan+ time. Grant or remove tickets for one player from their user page."
				title="Reward tickets"
			/>
			<TicketSettingsForm />
		</PageContainer>
	);
}

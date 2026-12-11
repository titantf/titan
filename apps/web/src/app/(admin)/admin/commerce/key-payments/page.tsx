import type { Role } from "@hype/auth/role-rank";
import { hasRole } from "@hype/auth/role-rank";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { AdminKeyPayments } from "@/components/tradebot/admin/admin-key-payments";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: "Key payments" };

/** Titan+ paid with TF2 keys through the trade bot (admin+). */
export default async function KeyPaymentsAdminPage() {
	const me = await getMe();
	if (!(me && hasRole(me.user.role as Role, "admin"))) {
		notFound();
	}
	return (
		<PageContainer className="max-w-7xl">
			<PageHeader
				description="Trade bot orders (TF2 keys → Titan Plus) and the ledger of received keys."
				title="Key payments"
			/>
			<AdminKeyPayments />
		</PageContainer>
	);
}

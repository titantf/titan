import { hasRole } from "@hype/auth/role-rank";
import type { Metadata } from "next";

import { requireAdminRole } from "@/components/admin/require-role";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SupplyAdmin } from "@/components/supply/admin/supply-admin";

export const metadata: Metadata = { title: "Supply Store admin" };

/** Supply Store staff tools (admin+; offers of value items are root only). */
export default async function SupplyAdminPage() {
	const me = await requireAdminRole("admin", "/admin/supply");
	return (
		<PageContainer className="max-w-7xl">
			<PageHeader
				description="Offers Titan sells on /supply, the orders waiting for delivery and the daily drop. Every change is written to the staff audit log."
				title="Supply Store"
			/>
			<SupplyAdmin isRoot={hasRole(me.user.role, "root")} />
		</PageContainer>
	);
}

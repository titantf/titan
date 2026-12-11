import { hasRole } from "@hype/auth/role-rank";
import type { Metadata } from "next";

import { requireAdminRole } from "@/components/admin/require-role";
import { AdminMetalOrders } from "@/components/commerce/admin-metal-orders";
import { AdminOrdersQueue } from "@/components/commerce/admin-orders";
import { PageContainer, PageHeader } from "@/components/site/page-header";

export const metadata: Metadata = { title: "Gem orders" };

/** orders.php / external/admin/orders.php, plus the metal orders to confirm. */
export default async function CommerceOrdersPage() {
	const me = await requireAdminRole("admin", "/admin/commerce/orders");
	return (
		<PageContainer className="max-w-7xl">
			<PageHeader
				description="Metal orders waiting for a confirmation, then pending and failed delivery orders grouped per player. Refreshes every 20 seconds."
				title="Orders"
			/>
			<AdminMetalOrders isRoot={hasRole(me.user.role, "root")} />
			<AdminOrdersQueue />
		</PageContainer>
	);
}

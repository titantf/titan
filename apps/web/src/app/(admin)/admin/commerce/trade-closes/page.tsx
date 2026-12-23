import type { Metadata } from "next";

import { StaffPage } from "@/components/admin/kit/surface";
import { requireAdminRole } from "@/components/admin/require-role";
import { TradeCloses } from "@/components/market/admin/trade-closes";

export const metadata: Metadata = { title: "Outpost sales" };

/** /admin/commerce/trade-closes?weeks: how Outpost posts closed (admin+). */
export default async function TradeClosesAdminPage() {
	await requireAdminRole("admin", "/admin/commerce/trade-closes");
	return (
		<StaffPage
			description="Where players say their Outpost posts sold when they close them, and how many closed by themselves. TF2 trades and Titan trade posts. Weeks start on Monday, UTC."
			title="Outpost sales"
		>
			<TradeCloses />
		</StaffPage>
	);
}

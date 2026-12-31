import { hasRole } from "@hype/auth/role-rank";
import type { Metadata } from "next";

import { StaffPage } from "@/components/admin/kit/surface";
import { requireAdminRole } from "@/components/admin/require-role";
import { HireFeeForm } from "@/components/hire/admin-fee-form";
import { HireAdminList } from "@/components/hire/admin-jobs";

export const metadata: Metadata = { title: "Player hire" };

export default async function AdminHirePage() {
	const me = await requireAdminRole("mod", "/admin/progression/hire");
	return (
		<StaffPage
			description="Players hire each other on the Idle server. Titan holds the gems until a job ends."
			title="Player hire"
		>
			<HireAdminList>
				<HireFeeForm canEdit={hasRole(me.user.role, "root")} />
			</HireAdminList>
		</StaffPage>
	);
}

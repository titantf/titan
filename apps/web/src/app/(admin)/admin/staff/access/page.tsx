import { hasRole } from "@hype/auth/role-rank";
import type { StaffAccessView } from "@hype/contracts/staff-access";
import type { Metadata } from "next";

import { StaffAccessPanel } from "@/components/admin/access-panel";
import { StaffPage } from "@/components/admin/kit/surface";
import { requireAdminRole } from "@/components/admin/require-role";
import { apiGet } from "@/lib/api";

export const metadata: Metadata = { title: "Staff access" };

/**
 * Which staff role may do what (#498), from the guards of the API itself
 * (`GET /api/admin/access`). The whole team reads it; owners change it.
 */
export default async function StaffAccessPage() {
	const me = await requireAdminRole("mod", "/admin/staff/access");
	// With the page: the rows drawn while it loaded jumped when it came in.
	const access = await apiGet<StaffAccessView>("/api/admin/access").catch(
		() => null
	);
	return (
		<StaffPage
			description="Who on the team can do what. Owners can do everything."
			title="Staff access"
		>
			<StaffAccessPanel
				initial={access}
				owner={hasRole(me.user.role, "root")}
			/>
		</StaffPage>
	);
}

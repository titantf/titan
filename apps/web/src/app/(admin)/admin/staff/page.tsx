import type { Metadata } from "next";

import { requireAdminRole } from "@/components/admin/require-role";
import { StaffManager } from "@/components/admin/staff-manager";

export const metadata: Metadata = { title: "Team" };

/** Team (legacy manage.php), root only. The manager renders the page frame. */
export default async function AdminStaffPage() {
	const me = await requireAdminRole("root", "/admin/staff");
	return <StaffManager viewerId={me.user.id} />;
}

import type { Metadata } from "next";

import { StaffEmailManager } from "@/components/admin/email/staff-email-manager";
import { requireAdminRole } from "@/components/admin/require-role";

export const metadata: Metadata = { title: "Staff email" };

/** Staff email addresses: admins set their own, owners everyone's. */
export default async function AdminEmailPage() {
	const me = await requireAdminRole("admin", "/admin/email");
	return <StaffEmailManager viewerId={me.user.id} />;
}

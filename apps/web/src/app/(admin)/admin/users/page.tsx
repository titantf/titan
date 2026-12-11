import type { Metadata } from "next";

import { StaffPage } from "@/components/admin/kit/surface";
import { requireAdminRole } from "@/components/admin/require-role";
import { UsersTable } from "@/components/admin/users-table";

export const metadata: Metadata = { title: "Players" };

/**
 * Players (legacy list_users.php + edit.php lookup). Filters live in the
 * address bar (`q`, `banned`, `staff`, `plus`, `role`, `sort`, `page`) and are
 * read by the table itself.
 */
export default async function AdminUsersPage() {
	await requireAdminRole("mod", "/admin/users");
	return (
		<StaffPage
			description="Find a player by name or SteamID. Open one to ban, sign out, adjust balances or change the role."
			title="Players"
		>
			<UsersTable />
		</StaffPage>
	);
}

import { hasRole } from "@hype/auth/role-rank";
import type { Metadata } from "next";

import { ForumManager } from "@/components/admin/forum/forum-manager";
import { StaffPage } from "@/components/admin/kit/surface";
import { requireAdminRole } from "@/components/admin/require-role";

export const metadata: Metadata = { title: "Forum" };

/**
 * Forum manager: threads, replies and categories. The view and its filters
 * live in the address bar (`view`, `state`, `category`, `q`, `author`,
 * `thread`, `page`) and are read by the manager itself. Moderators moderate
 * threads and replies; adding, editing and reordering categories needs admin.
 */
export default async function AdminForumPage() {
	const me = await requireAdminRole("mod", "/admin/forum");
	return (
		<StaffPage
			description="Pin, lock and sort threads, remove what breaks the rules, restore what staff removed by mistake."
			title="Forum"
		>
			<ForumManager
				canManageCategories={hasRole(me.user.role, "admin")}
				viewerId={me.user.id}
			/>
		</StaffPage>
	);
}

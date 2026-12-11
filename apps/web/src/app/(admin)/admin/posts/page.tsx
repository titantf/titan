import type { Metadata } from "next";

import { StaffPage } from "@/components/admin/kit/surface";
import { PostsManager } from "@/components/admin/posts/posts-manager";
import { requireAdminRole } from "@/components/admin/require-role";

export const metadata: Metadata = { title: "Posts" };

/**
 * Posts manager: activity posts, their comments and profile comments.
 * Filters live in the address bar (`kind`, `state`, `q`, `author`, `page`)
 * and are read by the manager itself; the player page links here with
 * `author=<user id or SteamID>`.
 */
export default async function AdminPostsPage() {
	const me = await requireAdminRole("mod", "/admin/posts");
	return (
		<StaffPage
			description="What players write in the activity feed and on profiles. Remove what breaks the rules, restore what staff removed by mistake."
			title="Posts"
		>
			<PostsManager viewerId={me.user.id} />
		</StaffPage>
	);
}

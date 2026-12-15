// Admin: manage forum tags (legacy forum_category rows had no UI).
import { hasRole } from "@hype/auth/role-rank";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { TagManager } from "@/components/forum/tag-manager";
import type { Category } from "@/components/forum/types";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetForPage } from "@/lib/api";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: "Forum tags" };

/** Admins only; anyone else with the link lands on the forum, not on a 404. */
export default async function ForumTagsPage() {
	const me = await getMe();
	if (!(me && hasRole(me.user.role, "admin"))) {
		redirect("/forum");
	}
	const { items } = await apiGetForPage<{ items: Category[] }>(
		"/api/forum/categories"
	);
	return (
		<PageContainer className="max-w-4xl">
			<PageHeader
				description="Tags group threads; lower priority sorts first. Colour is hex without #."
				title="Forum tags"
			/>
			<TagManager initial={items} />
		</PageContainer>
	);
}

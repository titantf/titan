import { redirect } from "next/navigation";

import { requireAdminRole } from "@/components/admin/require-role";

/**
 * The in-game news moved to the news manager (/admin/news), next to the blog
 * and the patch notes. This address stays so old links and bookmarks work.
 */
export default async function Page() {
	await requireAdminRole("mod", "/admin/news");
	redirect("/admin/news");
}

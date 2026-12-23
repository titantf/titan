// The old address of the forum tag manager, which is a staff console page
// now (/admin/forum/tags, #1333). Kept for bookmarks and old links.
import { hasRole } from "@hype/auth/role-rank";
import { redirect } from "next/navigation";

import { getMe } from "@/lib/session";
import { roleOf } from "@/lib/staff-role";

/** Admins go on to the console page; anyone else lands on the forum, not a 404. */
export default async function ForumTagsRedirect() {
	const me = await getMe();
	redirect(me && hasRole(roleOf(me), "admin") ? "/admin/forum/tags" : "/forum");
}

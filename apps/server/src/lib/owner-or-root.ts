// The one rule for a page that belongs to one person (titantf/titan#5077):
// its owner opens it, and root opens it at the same address. Admins, mods and
// everybody else get what a stranger gets. Every route behind such a page asks
// here; a check in the page alone is not one.
//
// `role` is the one of the request (`currentUser(c).role`): a staff member
// without their second step is a player there, so root counts only after it.
// What stays with the owner alone, root included: paying, private messages,
// sign-in and security settings.
import { hasRole } from "@hype/auth";
import type { OwnerAccess } from "@hype/contracts/owner-access";

export interface OwnerPageViewer {
	id: string;
	role?: string | null;
}

/** Root may open the pages of everybody. */
export const opensEveryPage = (role: string | null | undefined): boolean =>
	hasRole(role, "root");

/** As whom the viewer opens a page of `ownerId`; null: not at all. */
export function ownerOrRoot(
	viewer: OwnerPageViewer,
	ownerId: { toString: () => string }
): OwnerAccess | null {
	if (String(ownerId) === viewer.id) {
		return "owner";
	}
	return opensEveryPage(viewer.role) ? "root" : null;
}

// Viewer context shared by the social services.
import { hasRole } from "@hype/auth";

/** Signed-in viewer context used for per-item flags. */
export interface Viewer {
	id: string;
	name: string;
	role: string | null | undefined;
}

export const isModerator = (viewer: Viewer | null) =>
	Boolean(viewer && hasRole(viewer.role, "mod"));

/** May `viewer` see this player's items? A private inventory: owner and staff. */
export const canViewInventory = (
	owner: {
		settings?: { privateInventory?: boolean | null } | null;
		userId: unknown;
	},
	viewer: Viewer | null
): boolean =>
	!owner.settings?.privateInventory ||
	viewer?.id === String(owner.userId) ||
	isModerator(viewer);

/**
 * As whom the viewer reads the Insights of a post or a forum thread (#790,
 * #1213, #1528): its author, staff (mods and up), or not at all. Something
 * without an author has none.
 */
export function insightsRole(
	authorId: unknown,
	viewer: { id: string; role?: string | null } | null
): "author" | "staff" | null {
	if (!(viewer && authorId)) {
		return null;
	}
	if (String(authorId) === viewer.id) {
		return "author";
	}
	return hasRole(viewer.role, "mod") ? "staff" : null;
}

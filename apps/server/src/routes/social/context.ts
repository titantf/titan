// Viewer helpers shared by the social routers.
import { hasRole } from "@hype/auth";

import { type AppContext, currentProfile, currentUser } from "../../lib/http";
import { shownRole } from "../../lib/staff-buttons";
import type { Viewer } from "../../services/social/viewer";

/** Signed-in viewer (or null) for read endpoints. */
export function viewerOf(c: AppContext): Viewer | null {
	const user = c.get("user");
	if (!user) {
		return null;
	}
	return {
		id: user.id,
		name: c.get("profile")?.name || user.name,
		role: user.role,
	};
}

/** Signed-in viewer with a profile (throws 401/404) for write endpoints. */
export function actorOf(c: AppContext): Viewer & { steamId: string } {
	const user = currentUser(c);
	const profile = currentProfile(c);
	return {
		id: user.id,
		name: profile.name || user.name,
		role: user.role,
		steamId: profile.steamId,
	};
}

/** Viewer that may also be anonymous but carries a steamId when signed in. */
export function trackedViewerOf(
	c: AppContext
): (Viewer & { steamId: string }) | null {
	const viewer = viewerOf(c);
	const profile = c.get("profile");
	return viewer && profile ? { ...viewer, steamId: profile.steamId } : null;
}

/** Blog / patch editors (legacy "$master"). */
export const isEditor = (c: AppContext) =>
	hasRole(c.get("user")?.role, "admin");

/** The edit buttons; the drafts are for `isEditor`. */
export const showsEditor = (c: AppContext) =>
	hasRole(shownRole(c.get("user")?.role), "admin");

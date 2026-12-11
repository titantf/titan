// Who a live stream is, and which hints it may receive. The viewer is fixed
// when the stream opens, from the session the request carried; a session
// that changes (sign-in, sign-out, a role that ends) ends the stream and the
// client opens a new one (./session-watch.ts).
import type { LiveScope } from "@hype/contracts/live";

import type { LiveHubEvent } from "./hub";

export interface LiveViewer {
	/** Staff with the admin role (checked when the stream opened). */
	admin: boolean;
	/** Signed-in user, or null for a signed-out stream. */
	userId: string | null;
}

/** A stream without a session: public hints only. */
export const ANONYMOUS_VIEWER: LiveViewer = { admin: false, userId: null };

/** The scopes a viewer receives (the `scopes` of its `ready` event). */
export function scopesOf(viewer: LiveViewer): LiveScope[] {
	const scopes: LiveScope[] = ["public"];
	if (viewer.userId !== null) {
		scopes.push("own");
		if (viewer.admin) {
			scopes.push("admin");
		}
	}
	return scopes;
}

/** True when `viewer` may receive `event`. */
export function mayReceive(viewer: LiveViewer, event: LiveHubEvent): boolean {
	if (event.kind === "reset") {
		return true;
	}
	const { audience } = event;
	switch (audience.kind) {
		case "public":
			return true;
		case "signed-in":
			return viewer.userId !== null;
		case "users":
			return viewer.userId !== null && audience.userIds.includes(viewer.userId);
		case "admin":
			return viewer.userId !== null && viewer.admin;
		default:
			return false;
	}
}

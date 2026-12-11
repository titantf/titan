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

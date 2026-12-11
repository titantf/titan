// Shared by the Secret Santa routers.
import type { AppContext } from "../../lib/http";
import { currentProfile, currentUser } from "../../lib/http";
import type { SantaActor } from "../../services/secret-santa/common";

export const TAGS = ["secret-santa"];

/** The signed-in player (401 / 404 when missing). */
export function actorOf(c: AppContext): SantaActor {
	const user = currentUser(c);
	const profile = currentProfile(c);
	return {
		name: profile.name || user.name,
		role: user.role ?? "user",
		steamId: profile.steamId,
		userId: user.id,
	};
}

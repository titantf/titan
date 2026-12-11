// Actor helpers and params shared by the events routers.
import { z } from "zod";
import type { AppContext } from "../../lib/http";
import { getClientIp, objectId, unauthorized } from "../../lib/http";
import type { Actor } from "../../services/events/access";

export function actorOf(c: AppContext): Actor | null {
	const user = c.get("user");
	if (!user) {
		return null;
	}
	return {
		name: c.get("profile")?.name || user.name,
		role: user.role ?? "user",
		steamId:
			(user.steamId as string | undefined) ?? c.get("profile")?.steamId ?? null,
		userId: user.id,
	};
}

export function mustActor(c: AppContext): Actor {
	const actor = actorOf(c);
	if (!actor) {
		throw unauthorized();
	}
	return actor;
}

export const idParam = z.object({ id: objectId });

/** Who a page view is attributed to (signed-in user, else client IP). */
export const viewSubject = (c: AppContext) => {
	const user = c.get("user");
	return user ? `u:${user.id}` : `ip:${getClientIp(c)}`;
};

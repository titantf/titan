// Shared helpers of the chat routers.
import { userMirrorBanned } from "@hype/db/lib/bans";
import { z } from "zod";

import {
	type AppContext,
	currentProfile,
	currentUser,
	forbidden,
	objectId,
} from "../../lib/http";
import type { ChatActor } from "../../services/chat/emotes";

/** The signed-in user as a chat actor (401 / 404 when missing). */
export function actorOf(c: AppContext): ChatActor {
	const user = currentUser(c);
	const profile = currentProfile(c);
	return {
		name: profile.name || user.name,
		plusUntil: profile.plusUntil ?? null,
		role: user.role ?? "user",
		steamId: profile.steamId,
		userId: user.id,
	};
}

/** Optional actor for public reads. */
export function viewerOf(c: AppContext): ChatActor | null {
	return c.get("user") && c.get("profile") ? actorOf(c) : null;
}

/** Banned users may read but not post, create emotes or parties, until the ban ends. */
export function assertNotBanned(c: AppContext): void {
	const user = currentUser(c) as Parameters<typeof userMirrorBanned>[0];
	if (userMirrorBanned(user, new Date())) {
		throw forbidden("You are banned.");
	}
}

export const idParam = z.object({ id: objectId });

export const ok = { ok: true } as const;

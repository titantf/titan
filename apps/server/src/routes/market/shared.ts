// Pieces the /api/market routers share (../market.ts, ./trades.ts): the actor
// of a request, the common params and page shapes, and the rate limits (one
// instance each, so a limit counts every route that uses it).
import type { Context } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import {
	currentProfile,
	currentUser,
	objectId,
	rateLimit,
} from "../../lib/http";
import type { Actor } from "../../services/market/common";

export function actorOf(c: Context<AppEnv>): Actor {
	const user = currentUser(c);
	const profile = currentProfile(c);
	return {
		name: profile.name || user.name,
		steamId: profile.steamId ?? null,
		userId: user.id,
	};
}

export const idParam = z.object({ id: objectId });
export const searchQuery = z.object({
	search: z.string().trim().max(100).optional(),
});
export const cursorPageOf = <T extends z.ZodType>(item: T) =>
	z.object({ items: z.array(item), nextCursor: z.string().nullable() });
/** A searchable cursor page: the first page of a search counts the matches. */
export const searchedPageOf = <T extends z.ZodType>(item: T) =>
	cursorPageOf(item).extend({ total: z.number().int().optional() });

export const buyLimit = rateLimit({
	key: "market.buy",
	max: 30,
	windowMs: 60_000,
});
export const writeLimit = rateLimit({
	key: "market.write",
	max: 30,
	windowMs: 60_000,
});
export const partnerLimit = rateLimit({
	key: "market.trade-partner",
	max: 60,
	windowMs: 60_000,
});

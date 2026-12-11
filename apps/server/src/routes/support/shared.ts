import { z } from "zod";
import type { AppContext } from "../../lib/http";
import { currentUser } from "../../lib/http";
import { cleanText } from "../../lib/sanitize";
import type { Actor } from "../../services/support/tickets";

/** Resolve the acting user (session user + profile) for support services. */
export function actorOf(c: AppContext): Actor {
	const user = currentUser(c);
	const profile = c.get("profile");
	return {
		name: profile?.name || user.name,
		role: user.role ?? "user",
		steamId:
			profile?.steamId ?? (user.steamId as string | undefined | null) ?? null,
		userId: user.id,
	};
}

/** Optional actor for public routes. */
export const maybeActor = (c: AppContext): Actor | null =>
	c.get("user") ? actorOf(c) : null;

/** Required, cleaned single-line text. */
export const line = (max: number) =>
	z
		.string()
		.transform((s) => cleanText(s, max).replace(/\s+/gu, " "))
		.pipe(z.string().min(1, "Required").max(max));

/** Required, cleaned multi-line text (markdown). */
export const text = (max: number) =>
	z
		.string()
		.max(max * 2)
		.transform((s) => cleanText(s.replace(/\r/gu, ""), max))
		.pipe(z.string().min(1, "Required").max(max));

/** Optional multi-line text ("" allowed). */
export const optionalText = (max: number) =>
	z
		.string()
		.max(max * 2)
		.optional()
		.transform((s) => cleanText((s ?? "").replace(/\r/gu, ""), max));

/** Route param `:number` (ticket / invoice / server / article number). */
export const numberParam = z.object({
	number: z.coerce.number().int().positive().max(2_147_483_647),
});

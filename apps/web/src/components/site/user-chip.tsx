import type { Route } from "next";

/**
 * Canonical profile URL. Always link `/u/<steamId>` directly (the `/profiles/*`
 * route only resolves legacy keys and redirects). Returns null without a
 * SteamID so callers render plain text instead of a link that 404s.
 */
export function profileHref(steamId: string | null | undefined): Route | null {
	if (!steamId) {
		return null;
	}
	return `/u/${steamId}` as Route;
}

/**
 * Request facts shared by the wide event enricher and the staff audit trail.
 * Dependency-free apart from Hono, so unit tests can call it on a bare app.
 */
import type { Context } from "hono";
import { matchedRoutes } from "hono/route";

/**
 * The registered pattern of the route that answered (`/api/market/listings/:id/buy`),
 * or null when only middleware matched (404). Wildcard middleware mounts
 * (`/api/*`) are skipped.
 */
export function routePattern(c: Context): string | null {
	let routes: ReturnType<typeof matchedRoutes>;
	try {
		routes = matchedRoutes(c);
	} catch {
		return null;
	}
	for (let i = routes.length - 1; i >= 0; i -= 1) {
		const route = routes[i];
		if (route && route.method !== "ALL" && !route.path.endsWith("*")) {
			return route.path;
		}
	}
	return null;
}

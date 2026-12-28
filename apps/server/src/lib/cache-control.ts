// Cache-Control for /api/*: private, no-store unless a handler sets its own
// policy with cacheFor. Re-exported by lib/http.ts.
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { AppEnv } from "./http";

/**
 * Default cache policy for `/api/*`: responses are `private, no-store` unless
 * the handler set its own `Cache-Control` (use `cacheFor`). Errors always are:
 * a handler that called `cacheFor` and then failed would let browsers and
 * caches keep the error.
 */
export const noStoreByDefault = createMiddleware<AppEnv>(async (c, next) => {
	await next();
	const policy = c.res.headers.get("Cache-Control");
	if (!policy || (c.res.status >= 400 && !policy.includes("no-store"))) {
		c.res.headers.set("Cache-Control", "private, no-store");
	}
});

/**
 * Set `Cache-Control` for this response.
 * - `public`: same for everyone (static meta/options, public stats) — CDNs may cache.
 * - `private`: per-user data the browser may reuse briefly.
 * @example cacheFor(c, 300) // public, max-age=300, stale-while-revalidate=60
 */
export function cacheFor(
	c: Context,
	seconds: number,
	{
		scope = "public",
		staleWhileRevalidate = Math.min(60, seconds),
	}: { scope?: "public" | "private"; staleWhileRevalidate?: number } = {}
): void {
	c.header(
		"Cache-Control",
		`${scope}, max-age=${Math.max(0, Math.floor(seconds))}${staleWhileRevalidate > 0 ? `, stale-while-revalidate=${staleWhileRevalidate}` : ""}`
	);
}

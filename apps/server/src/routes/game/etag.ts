// Weak ETag + 304 for Game API v1 reads. Game server routes skip the app's
// generic ETag middleware (lib/http.ts `isGameServerRoute`), so a read that
// wants revalidation sets its own: a hash of the exact JSON body, `no-cache`
// so every use revalidates, and a 304 when `If-None-Match` names it.
import { createHash } from "node:crypto";

import type { Context } from "hono";

const WEAK_PREFIX_RE = /^W\//u;

/** Weak ETag of a body (first 128 bits of its SHA-256). */
export const weakEtagOf = (body: string): string =>
	`W/"${createHash("sha256").update(body).digest("hex").slice(0, 32)}"`;

/** True when an `If-None-Match` header (a list, `*`, weak or strong tags) names `etag`. */
export function ifNoneMatchHits(
	header: string | undefined,
	etag: string
): boolean {
	if (!header) {
		return false;
	}
	if (header.trim() === "*") {
		return true;
	}
	const opaque = etag.replace(WEAK_PREFIX_RE, "");
	return header
		.split(",")
		.some((tag) => tag.trim().replace(WEAK_PREFIX_RE, "") === opaque);
}

/** Send `value` as JSON with a weak ETag, or an empty 304 when the caller already has it. */
export function jsonWithEtag(c: Context, value: unknown): Response {
	const body = JSON.stringify(value);
	const etag = weakEtagOf(body);
	c.header("ETag", etag);
	c.header("Cache-Control", "no-cache");
	if (ifNoneMatchHits(c.req.header("if-none-match"), etag)) {
		return c.body(null, 304);
	}
	c.header("content-type", "application/json");
	return c.body(body);
}

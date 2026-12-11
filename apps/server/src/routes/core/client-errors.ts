// Client error intake: crashes caught by the web error boundaries, the
// native app's and the desktop app's root boundaries and the extension popup
// (cookie-less; exempt from the origin check, lib/http.ts `csrf`) become
// structured server events
// (`action: "client.error"`, warn level) with the client build, route,
// digest and the request id the client last saw.
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { rateLimit, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";

const text = (max: number) =>
	z
		.string()
		.trim()
		.max(max * 4)
		.transform((s) => s.slice(0, max));

export const clientErrorReportSchema = z.object({
	/** Which client: web, native, extension, desktop. */
	app: z.enum(["web", "native", "extension", "desktop"]),
	/** Next.js error digest (server-rendered errors) when present. */
	digest: text(64).optional(),
	message: text(500),
	name: text(64).optional(),
	/** The `X-Request-Id` of the last failed API call, when known. */
	requestId: text(64).optional(),
	/** Route or screen (path only; no query string). */
	route: text(200).optional(),
	stack: text(4000).optional(),
	version: text(32).optional(),
});

export const clientErrorRoutes = new Hono<AppEnv>().post(
	"/client-errors",
	describe({
		description:
			"Report an error caught by a client error boundary. Recorded as a server event; always 204.",
		status: 204,
		summary: "Report a client error",
		tags: ["core"],
	}),
	rateLimit({
		by: "ip",
		key: "core.client-errors",
		max: 30,
		store: "memory",
		windowMs: 60_000,
	}),
	validate("json", clientErrorReportSchema),
	(c) => {
		const report = c.req.valid("json");
		const route = report.route?.split("?")[0];
		c.get("log")?.warn("client error", {
			action: "client.error",
			clientError: { ...report, route },
		});
		return c.body(null, 204);
	}
);

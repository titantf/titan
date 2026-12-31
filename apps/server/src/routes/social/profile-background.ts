// A phone's copy of a player's profile background that lives on another site
// (#1459). Mounted at /api/social/profiles by ../social.ts, next to the
// profile routes; the copies are made in services/social/background-copy.ts.
import { BACKGROUND_COPY_FILE } from "@hype/contracts/background-copy";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, notFound, rateLimit, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import {
	backgroundCopies,
	copiedBackground,
} from "../../services/social/background-copy";
import { viewerOf } from "./context";

const copyParam = z.object({
	file: z.string().regex(BACKGROUND_COPY_FILE, "Invalid file"),
	steamId: z.string().regex(/^\d{17}$/, "Invalid SteamID64"),
});

export const profileBackgroundRoutes = new Hono<AppEnv>()
	/**
	 * GET /api/social/profiles/:steamId/background/:file: a phone's copy of a background
	 * that lives on another site (#1459). A picture that cannot be copied comes
	 * from its own place, for a picture on a page only: opened as a page, this
	 * address must not send anybody to another site.
	 */
	.get(
		"/:steamId/background/:file",
		describe({
			contentType: "image/webp",
			errors: [{ code: "NOT_FOUND", status: 404 }],
			summary:
				"A small WebP copy (up to 1024 px wide) of a player's profile background that lives on another site. The site makes the file name from the background's address. Answers 302 to the original when it cannot be copied and the browser asks for a picture.",
			tags: ["social"],
		}),
		rateLimit({
			key: "social.profile_background",
			max: 120,
			store: "memory",
			windowMs: 60_000,
		}),
		validate("param", copyParam),
		async (c) => {
			const { file, steamId } = c.req.valid("param");
			const { address, shared } = await copiedBackground(
				steamId,
				file,
				viewerOf(c)
			);
			const copy = await backgroundCopies.copyOf(address);
			if (!copy) {
				if (c.req.header("sec-fetch-dest") !== "image") {
					throw notFound("There is no copy of this background.");
				}
				c.header("cache-control", "private, no-store");
				return c.redirect(address, 302);
			}
			return new Response(new Uint8Array(copy), {
				headers: {
					"cache-control": shared
						? "public, max-age=31536000, immutable"
						: "private, no-store",
					"content-security-policy": "default-src 'none'; sandbox",
					"content-type": "image/webp",
					"x-content-type-options": "nosniff",
				},
			});
		}
	);

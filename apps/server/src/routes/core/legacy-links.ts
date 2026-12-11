// Legacy numeric ids from old titan.tf links → current ObjectId (for redirects).
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { cacheFor, notFound, validate } from "../../lib/http";
import {
	LEGACY_LINK_KINDS,
	resolveLegacyLink,
} from "../../services/core/legacy-links";

export const legacyLinkRoutes = new Hono<AppEnv>()
	/** GET /api/core/legacy/:kind/:legacyId → { id } (404 when nothing was imported with that id). */
	.get(
		"/:kind/:legacyId",
		validate(
			"param",
			z.object({
				kind: z.enum(LEGACY_LINK_KINDS),
				legacyId: z.coerce.number().int().positive().max(2_147_483_647),
			})
		),
		async (c) => {
			const { kind, legacyId } = c.req.valid("param");
			const id = await resolveLegacyLink(kind, legacyId);
			if (!id) {
				throw notFound("Not found");
			}
			cacheFor(c, 3600);
			return c.json({ id });
		}
	);

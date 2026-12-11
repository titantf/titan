// Work package: progression — battle pass (legacy battlepass.php).
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { notFound, validate } from "../../lib/http";
import {
	getBattlepass,
	listCampaigns,
} from "../../services/progression/battlepass";

const slugSchema = z.object({
	slug: z
		.string()
		.min(1)
		.max(64)
		.regex(/^[A-Za-z0-9-_]+$/u, "Invalid campaign"),
});

export const battlepassRoutes = new Hono<AppEnv>()
	.get("/", async (c) => c.json({ items: await listCampaigns() }))
	.get("/:slug", validate("param", slugSchema), async (c) => {
		const { slug } = c.req.valid("param");
		const detail = await getBattlepass(slug, c.get("user")?.id ?? null);
		if (!detail) {
			throw notFound("Battle pass not found");
		}
		return c.json(detail);
	});

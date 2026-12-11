// Work package: titles (titles of the day and the weekly region owners).
// Mounted at /api/titles by ./index.ts. The chip beside a name does not come
// from here: it rides on every player reference (services/titles/holders.ts).
//
//   GET  /                        public  holders now, the running races, your own numbers
//   GET  /players/:steamId        public  a player's titles now and their history
//   POST /admin/:id/revoke        admin   take a title away from its holder { reason }
import { hasRole } from "@hype/auth";
import { staffReasonSchema } from "@hype/contracts/admin";
import {
	playerTitlesSchema,
	titleRevokeResultSchema,
	titlesPageSchema,
} from "@hype/contracts/titles";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../lib/http";
import { notFound, objectId, requireRole, validate } from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { staffActorOf } from "../lib/staff-audit";
import { playerTitles, titlesPage } from "../services/titles/page";
import { revokeTitle } from "../services/titles/revoke";

const steamIdParam = z.object({ steamId: z.string().regex(/^\d{17}$/u) });
const idParam = z.object({ id: objectId });

const adminRoutes = new Hono<AppEnv>()
	.use(requireRole("admin"))
	/** POST /api/titles/admin/:id/revoke { reason } → { id, revoked, titleId }. */
	.post(
		"/:id/revoke",
		describe({
			errors: [
				{ code: "TITLE_NOT_FOUND", status: 404 },
				{ code: "TITLE_NOT_HELD", status: 409 },
				{ code: "TITLE_ALREADY_REVOKED", status: 409 },
				{ code: "TITLE_PERIOD_OVER", status: 409 },
			],
			response: titleRevokeResultSchema,
			summary:
				"Take a title away from its current holder; it rests until it moves on",
			tags: ["titles"],
		}),
		idempotent(),
		validate("param", idParam),
		validate("json", staffReasonSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const { reason } = c.req.valid("json");
			return c.json(await revokeTitle(id, staffActorOf(c), reason));
		}
	);

export const titlesRoutes = new Hono<AppEnv>()
	/** GET /api/titles → TitlesPage. */
	.get(
		"/",
		describe({
			response: titlesPageSchema,
			summary:
				"Titles of the day and region owners: holders now, the running races and your own numbers",
			tags: ["titles"],
		}),
		async (c) => {
			const user = c.get("user");
			const profile = c.get("profile");
			return c.json(
				await titlesPage(
					user
						? { country: profile?.country, role: user.role, userId: user.id }
						: null
				)
			);
		}
	)
	/** GET /api/titles/players/:steamId → { current, history }. */
	.get(
		"/players/:steamId",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: playerTitlesSchema,
			summary: "The titles a player holds now and how often they held each",
			tags: ["titles"],
		}),
		validate("param", steamIdParam),
		async (c) => {
			const user = c.get("user");
			const titles = await playerTitles(
				c.req.valid("param").steamId,
				// A private profile's titles: the owner and staff only.
				(userId) =>
					Boolean(user) && (user?.id === userId || hasRole(user?.role, "mod"))
			);
			if (!titles) {
				throw notFound();
			}
			return c.json(titles);
		}
	)
	.route("/admin", adminRoutes);

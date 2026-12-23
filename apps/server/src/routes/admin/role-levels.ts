// Role levels on the admin player page (/admin/users/:id, #1431): Contributor,
// Donor, Hero, YouTube and Twitch. Reads are mod+ like the page. Setting or
// taking away a level is for root, who manages the staff roles too: it gives
// a badge and a title. Both ask for a reason, which goes in the staff log.
import { staffReasonSchema } from "@hype/contracts/admin";
import {
	adminRoleLevelsSchema,
	roleLevelInputSchema,
	roleLevelParamSchema,
} from "@hype/contracts/role-levels-admin";
import { Hono } from "hono";

import { type AppEnv, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	adminRoleLevelsOf,
	clearRoleLevel,
	setRoleLevel,
} from "../../services/titles/role-levels-admin";
import {
	actorOf,
	assertCanModerate,
	idParam,
	loadTarget,
	targetLabel,
} from "./shared";

const levelParams = idParam.extend(roleLevelParamSchema.shape);

export const roleLevelRoutes = new Hono<AppEnv>()
	/** GET /api/admin/users/:id/levels (mod+). */
	.get(
		"/users/:id/levels",
		describe({
			response: adminRoleLevelsSchema,
			summary: "Role levels of a user: counted, set by hand and shown",
		}),
		requireRole("mod"),
		validate("param", idParam),
		async (c) => {
			const { id } = c.req.valid("param");
			await loadTarget(id);
			return c.json(await adminRoleLevelsOf(id));
		}
	)
	/** PUT /api/admin/users/:id/levels/:role { level, reason } (root). */
	.put(
		"/users/:id/levels/:role",
		describe({
			response: adminRoleLevelsSchema,
			summary: "Set the least level a user has in a role (root)",
		}),
		requireRole("root"),
		idempotent(),
		validate("param", levelParams),
		validate("json", roleLevelInputSchema),
		async (c) => {
			const { id, role } = c.req.valid("param");
			const target = await loadTarget(id);
			assertCanModerate(c, target);
			await setRoleLevel({
				...c.req.valid("json"),
				by: actorOf(c),
				role,
				target: {
					id,
					label: targetLabel(target, id),
					steamId: target.steamId,
				},
			});
			return c.json(await adminRoleLevelsOf(id));
		}
	)
	/** DELETE /api/admin/users/:id/levels/:role { reason } (root). */
	.delete(
		"/users/:id/levels/:role",
		describe({
			response: adminRoleLevelsSchema,
			summary: "Take away a role level set by hand (root)",
		}),
		requireRole("root"),
		idempotent(),
		validate("param", levelParams),
		validate("json", staffReasonSchema),
		async (c) => {
			const { id, role } = c.req.valid("param");
			const target = await loadTarget(id);
			assertCanModerate(c, target);
			await clearRoleLevel({
				...c.req.valid("json"),
				by: actorOf(c),
				role,
				target: {
					id,
					label: targetLabel(target, id),
					steamId: target.steamId,
				},
			});
			return c.json(await adminRoleLevelsOf(id));
		}
	);

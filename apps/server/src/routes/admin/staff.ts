// Staff roles (legacy manage.php). Stored in the core RoleGrant; see
// services/admin/staff.ts.
import { staffInputSchema, staffReasonSchema } from "@hype/contracts/admin";
import { Hono } from "hono";
import type { AppEnv } from "../../lib/http";
import {
	badRequest,
	currentUser,
	HttpError,
	requireRole,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { logStaffAction } from "../../services/admin/logs";
import {
	DEFAULT_STAFF_FLAGS,
	removeStaff,
	upsertStaff,
} from "../../services/admin/staff";
import { listStaff } from "../../services/admin/users";
import { staffListSchema } from "./people-schemas";
import { actorOf, idParam, loadTarget, targetLabel } from "./shared";

export const staffRoutes = new Hono<AppEnv>()
	/** GET /api/admin/staff — root (manage.php member list). */
	.get(
		"/staff",
		describe({
			response: staffListSchema,
			summary: "List staff (root)",
			tags: ["admin"],
		}),
		requireRole("root"),
		async (c) => c.json({ items: await listStaff() })
	)
	/** PUT /api/admin/staff/:id { role, nickname, flags?, expiresAt? } — root: add or edit a staff role. */
	.put(
		"/staff/:id",
		requireRole("root"),
		idempotent(),
		validate("param", idParam),
		validate("json", staffInputSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const body = c.req.valid("json");
			if (id === currentUser(c).id) {
				throw new HttpError(
					400,
					"CANNOT_MODIFY_SELF",
					"You cannot change your own role"
				);
			}
			if (body.expiresAt && body.expiresAt.getTime() <= Date.now()) {
				throw badRequest("Expiry must be in the future");
			}
			const target = await loadTarget(id);
			const staff = await upsertStaff(id, target.steamId, {
				expiresAt: body.expiresAt ?? null,
				flags: body.flags ?? DEFAULT_STAFF_FLAGS,
				nickname: body.nickname,
				role: body.role,
			});
			await logStaffAction(
				actorOf(c),
				`set role of ${targetLabel(target, id)} to ${staff.role} (${staff.flags})${body.expiresAt ? ` until ${body.expiresAt.toISOString()}` : ""}`
			);
			return c.json({ staff });
		}
	)
	/** DELETE /api/admin/staff/:id { reason } — root: remove a staff role. */
	.delete(
		"/staff/:id",
		requireRole("root"),
		idempotent(),
		validate("param", idParam),
		validate("json", staffReasonSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const { reason } = c.req.valid("json");
			if (id === currentUser(c).id) {
				throw new HttpError(
					400,
					"CANNOT_MODIFY_SELF",
					"You cannot change your own role"
				);
			}
			const target = await loadTarget(id);
			await removeStaff(id, target.steamId);
			await logStaffAction(
				actorOf(c),
				`removed the ${target.role ?? "user"} role of ${targetLabel(target, id)} (${reason})`
			);
			return c.json({ ok: true });
		}
	);

// Staff roles (legacy manage.php). Stored in the core RoleGrant; see
// services/admin/staff.ts. Every change is in the staff audit log and is
// pushed to the online servers it covers (services/admin/staff-sync.ts).
import { hasRole } from "@hype/auth/lib/roles";
import { staffInputSchema, staffReasonSchema } from "@hype/contracts/admin";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppContext,
	type AppEnv,
	badRequest,
	currentUser,
	HttpError,
	requireRole,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { endFormerStaffEmail } from "../../services/admin/email/former";
import { logStaffAction } from "../../services/admin/logs";
import {
	listServerChoices,
	scopeLabel,
} from "../../services/admin/server-choices";
import {
	assertRoleSeen,
	DEFAULT_STAFF_FLAGS,
	removeStaff,
	upsertStaff,
} from "../../services/admin/staff";
import { staffActivity } from "../../services/admin/staff-activity";
import { queueStaffRefresh } from "../../services/admin/staff-sync";
import { listTeam } from "../../services/admin/team";
import { notify } from "../../services/core/notifications";
import {
	askNewSignIn,
	hasMethod,
	loadTwoStep,
	markOwnerSteppedDown,
	OWNER_LATELY_DAYS,
	ownerLately,
	resetTwoStep,
} from "../../services/two-step/store";
import {
	staffActivityQuerySchema,
	staffActivitySchema,
	staffListSchema,
	staffServerChoicesSchema,
} from "./people-schemas";
import { actorOf, idParam, loadTarget, targetLabel } from "./shared";

/** Ids are hex: the same account may come in capital letters. */
function refuseSelf(c: AppContext, id: string, message: string): void {
	if (id.toLowerCase() === currentUser(c).id) {
		throw new HttpError(400, "CANNOT_MODIFY_SELF", message);
	}
}

export const staffRoutes = new Hono<AppEnv>()
	/** GET /api/admin/staff — mod+: the team with levels; root also gets each role's settings. */
	.get(
		"/staff",
		describe({
			response: staffListSchema,
			summary:
				"The team: every staff member with their Team levels; owners also get each role's settings",
			tags: ["admin"],
		}),
		requireRole("mod"),
		async (c) =>
			c.json({
				items: await listTeam({ manage: hasRole(currentUser(c).role, "root") }),
			})
	)
	/** GET /api/admin/staff/activity?days=7|30 — root: what each staff member did (#242). */
	.get(
		"/staff/activity",
		describe({
			response: staffActivitySchema,
			summary:
				"What every staff member did in the last 7 or 30 days: actions by type, last action, hours on the servers and open follow-ups",
			tags: ["admin"],
		}),
		requireRole("root"),
		validate("query", staffActivityQuerySchema),
		async (c) =>
			c.json(await staffActivity(c.req.valid("query").days === "30" ? 30 : 7))
	)
	/** GET /api/admin/staff/servers — mod+: servers and modes of the scope pickers (bans, admin grants). */
	.get(
		"/staff/servers",
		describe({
			response: staffServerChoicesSchema,
			summary: "Servers and modes a ban or an admin grant can be limited to",
			tags: ["admin"],
		}),
		requireRole("mod"),
		async (c) => c.json(await listServerChoices())
	)
	/** PUT /api/admin/staff/:id { role, nickname, flags?, expiresAt?, servers? } — root: add or edit a staff role. */
	.put(
		"/staff/:id",
		requireRole("root"),
		idempotent(),
		validate("param", idParam),
		validate("json", staffInputSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const body = c.req.valid("json");
			refuseSelf(c, id, "You cannot change your own role");
			if (body.expiresAt && body.expiresAt.getTime() <= Date.now()) {
				throw badRequest("Expiry must be in the future");
			}
			const target = await loadTarget(id);
			if (body.seen) {
				await assertRoleSeen(target.steamId, body.seen);
			}
			if (body.role === "root") {
				// An owner role with an end date ends by itself: marked now.
				if (body.expiresAt) {
					await markOwnerSteppedDown(id, body.expiresAt);
				}
			} else if (hasRole(target.role, "root")) {
				await markOwnerSteppedDown(id);
			}
			// Before the role: its first second step needs a new Steam sign-in.
			if (!hasRole(target.role, "mod")) {
				await askNewSignIn(id);
			}
			const staff = await upsertStaff(id, target.steamId, {
				expiresAt: body.expiresAt ?? null,
				flags: body.flags ?? DEFAULT_STAFF_FLAGS,
				nickname: body.nickname,
				role: body.role,
				servers: body.servers,
			});
			const actor = actorOf(c);
			await logStaffAction(
				actor,
				`set role of ${targetLabel(target, id)} to ${staff.role} (${staff.flags}) on ${await scopeLabel(staff.servers)}${body.expiresAt ? ` until ${body.expiresAt.toISOString()}` : ""}`
			);
			// Empty previousServers: the player had no staff flags anywhere.
			const scopes = staff.previousServers.length
				? [staff.previousServers, staff.servers]
				: [staff.servers];
			const refreshed = await queueStaffRefresh(scopes, {
				steamId: actor.steamId,
				userId: actor.id,
			});
			// Lowered below admin: their staff address ends too.
			await endFormerStaffEmail({ actor, userId: id });
			return c.json({ refreshed: refreshed.length, staff });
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
			refuseSelf(c, id, "You cannot change your own role");
			const target = await loadTarget(id);
			if (hasRole(target.role, "root")) {
				await markOwnerSteppedDown(id);
			}
			const servers = await removeStaff(id, target.steamId);
			const actor = actorOf(c);
			await logStaffAction(
				actor,
				`removed the ${target.role ?? "user"} role of ${targetLabel(target, id)} (${reason})`
			);
			const refreshed = await queueStaffRefresh([servers], {
				steamId: actor.steamId,
				userId: actor.id,
			});
			await endFormerStaffEmail({ actor, userId: id });
			return c.json({ ok: true, refreshed: refreshed.length });
		}
	)
	/**
	 * POST /api/admin/staff/:id/two-step/reset { reason } — root: a lost device.
	 * Clears every second step and signs the person out everywhere; they set up
	 * a new one before staff tools open again. An owner's own is reset on the server only (scripts/two-step.ts), also for some days after
	 * they stepped down, so one owner session cannot take over another owner.
	 */
	.post(
		"/staff/:id/two-step/reset",
		describe({
			errors: [
				{ code: "CANNOT_MODIFY_SELF", status: 400 },
				{ code: "OWNER_RESET_ON_SERVER", status: 403 },
				{ code: "NOT_FOUND", status: 404 },
				{ code: "NO_METHOD", status: 409 },
			],
			response: z.object({ ok: z.literal(true), sessions: z.number().int() }),
			summary: "Reset a staff member's two-step sign-in after a lost device",
			tags: ["admin"],
		}),
		requireRole("root"),
		idempotent(),
		validate("param", idParam),
		validate("json", staffReasonSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const { reason } = c.req.valid("json");
			refuseSelf(c, id, "You cannot reset your own two-step sign-in here");
			const target = await loadTarget(id);
			if (!hasRole(target.role, "mod")) {
				throw badRequest("This player has no staff role");
			}
			if (hasRole(target.role, "root")) {
				throw new HttpError(
					403,
					"OWNER_RESET_ON_SERVER",
					"An owner's two-step sign-in can only be reset on the server"
				);
			}
			const row = await loadTwoStep(id);
			if (ownerLately(row, new Date())) {
				throw new HttpError(
					403,
					"OWNER_RESET_ON_SERVER",
					`This person was an owner in the last ${OWNER_LATELY_DAYS} days. Their two-step sign-in can only be reset on the server`
				);
			}
			if (!hasMethod(row)) {
				throw new HttpError(
					409,
					"NO_METHOD",
					"Nothing is set up on this account. They can set it up themselves on any staff page."
				);
			}
			await logStaffAction(
				actorOf(c),
				`reset the two-step sign-in of ${targetLabel(target, id)} (${reason})`
			);
			const { sessions } = await resetTwoStep(id);
			await notify({
				href: "/two-step",
				message:
					"An owner reset your two-step sign-in and signed you out everywhere. Set it up again to use staff tools.",
				recipientId: id,
				title: "Two-step sign-in reset",
				type: "security.two_step",
			});
			return c.json({ ok: true as const, sessions });
		}
	);

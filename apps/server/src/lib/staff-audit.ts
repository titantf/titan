/**
 * Staff audit trail: every successful staff mutation leaves a row in the
 * staff log (`ServerLog`, `/admin/logs`).
 *
 * `requireRole()` wraps its route in `staffAuditTrail`. Handlers that write a
 * specific entry themselves (`logStaffAction`, with amounts and targets, in
 * the same transaction) are left alone; for any other successful staff
 * mutation the trail writes a generic entry (`POST /api/… (id=…)`), so a new
 * staff route can never be silently unaudited. `staff-audit-coverage.test.ts`
 * walks the route table and fails on a staff mutation without the trail.
 */
import { hasRole } from "@hype/auth";
import { IDEMPOTENT_REPLAY_HEADER } from "@hype/contracts/idempotency";
import type { Context, MiddlewareHandler } from "hono";

import {
	logStaffAction,
	type StaffActor,
	type StaffAuditScope,
	staffAuditScope,
} from "../services/admin/logs";
import { routePattern } from "./request-context";

const MUTATING = new Set(["DELETE", "PATCH", "POST", "PUT"]);

/**
 * Staff POST routes that change nothing (renders, previews, checks): no audit row,
 * or every keystroke of an editor would flood /admin/logs.
 */
export const READ_ONLY_STAFF_ROUTES = new Set([
	"POST /api/admin/preview",
	"POST /api/core/two-step/app/start",
	"POST /api/core/two-step/confirm/options",
	"POST /api/core/two-step/passkeys/options",
	"POST /api/servers/admin/mission-pools/check",
]);

// biome-ignore lint/complexity/noBannedTypes: keyed by middleware function identity
const audited = new WeakSet<Function>();

/** Mark a middleware as one that opens the staff audit trail (route-table test). */
export function markStaffAudited<T extends MiddlewareHandler>(handler: T): T {
	audited.add(handler);
	return handler;
}

// biome-ignore lint/complexity/noBannedTypes: keyed by middleware function identity
export const isStaffAudited = (handler: Function): boolean =>
	audited.has(handler);

interface ActorContext {
	get: (key: "user" | "profile") => unknown;
}

interface ActorUser {
	id: string;
	name: string;
	role?: string | null;
	steamId?: string | null;
}

interface ActorProfile {
	name?: string | null;
	steamId?: string | null;
}

/** The signed-in staff member as a staff log actor. */
export function staffActorOf(c: Context): StaffActor {
	const ctx = c as unknown as ActorContext;
	const user = ctx.get("user") as ActorUser | null;
	if (!user) {
		throw new Error("staffActorOf: no user on the request");
	}
	const profile = ctx.get("profile") as ActorProfile | null;
	return {
		id: user.id,
		name: profile?.name || user.name,
		steamId: (user.steamId ?? profile?.steamId) || null,
	};
}

/** `PATCH /api/forum/threads/:id/moderation (id=…)` — the generic entry. */
export function describeStaffRequest(c: Context): string {
	const pattern = routePattern(c) ?? c.req.path;
	const params = Object.entries(c.req.param() as Record<string, string>)
		.map(([k, v]) => `${k}=${v}`)
		.join(", ");
	return `${c.req.method} ${pattern}${params ? ` (${params})` : ""}`;
}

/**
 * Open the audit scope for a staff mutation (once per request, however many
 * `requireRole` layers the route has); after a 2xx/3xx answer, write the
 * generic entry unless the handler logged one.
 */
export const staffAuditTrail: MiddlewareHandler = async (c, next) => {
	if (
		!MUTATING.has(c.req.method) ||
		staffAuditScope.getStore() ||
		READ_ONLY_STAFF_ROUTES.has(`${c.req.method} ${routePattern(c) ?? ""}`)
	) {
		await next();
		return;
	}
	const scope: StaffAuditScope = { actions: [] };
	await staffAuditScope.run(scope, () => next());
	const user = (c as unknown as ActorContext).get("user") as ActorUser | null;
	if (
		c.res.status >= 400 ||
		!user ||
		!hasRole(user.role, "mod") ||
		// An idempotent replay ran nothing: the original request was logged.
		c.res.headers.has(IDEMPOTENT_REPLAY_HEADER)
	) {
		return;
	}
	let fallback = false;
	if (scope.actions.length === 0) {
		const action = describeStaffRequest(c);
		try {
			await logStaffAction(staffActorOf(c), action);
			fallback = true;
		} catch (error) {
			c.get("log")?.error(error as Error, {
				action: "staff.audit_failed",
				staff: { action },
			});
		}
		scope.actions.push(action);
	}
	c.get("log")?.set({ staff: { actions: scope.actions, generic: fallback } });
};

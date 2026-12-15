// Users: search (list_users.php), detail, bans / sessions (manage.php) and
// balance adjustments (edit.php).
import {
	balanceInputSchema,
	banInputSchema,
	STAFF_ROLE_VALUES,
	staffReasonSchema,
} from "@hype/contracts/admin";
import { IDEMPOTENCY_HEADER } from "@hype/contracts/idempotency";
import { ADMIN_USER_SORTS } from "@hype/contracts/staff-people";
import { pageQuerySchema, pageResult } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	notFound,
	rateLimit,
	requireRole,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { auth } from "../../services";
import { adjustBalance } from "../../services/admin/balance";
import { requestUnban } from "../../services/admin/ban-unban";
import { banFromWebsite } from "../../services/admin/bans";
import { logStaffAction } from "../../services/admin/logs";
import { userCounts } from "../../services/admin/user-filters";
import {
	getUserDetail,
	searchUsers,
	USER_SEARCH_LIMIT,
} from "../../services/admin/users";
import { adminUserPageSchema } from "./people-schemas";
import {
	actorOf,
	assertCanModerate,
	idParam,
	loadTarget,
	targetLabel,
} from "./shared";

const flag = z.enum(["0", "1"]).optional();

const userSearchQuery = pageQuerySchema.extend({
	banned: flag,
	/** `1`: also return the totals for the filter chips. */
	counts: flag,
	limit: z.coerce.number().int().min(1).max(USER_SEARCH_LIMIT).default(25),
	/** `1`: Titan Plus runs now (staff who only have the staff perk left out). */
	plus: flag,
	q: z.string().trim().max(64).optional(),
	role: z.enum(["user", ...STAFF_ROLE_VALUES]).optional(),
	sort: z.enum(ADMIN_USER_SORTS).default("seen"),
	/** `1`: any staff role. */
	staff: flag,
});

const ok = { ok: true } as const;

export const usersRoutes = new Hono<AppEnv>()
	/**
	 * GET /api/admin/users?q&role&staff&banned&plus&sort&counts&page&limit
	 * (mod and up). `sort`: seen (default), joined, oldest, name. `role` with
	 * `staff=1` narrows the staff to one role.
	 */
	.get(
		"/users",
		describe({
			response: adminUserPageSchema,
			summary: "Search players (staff console)",
			tags: ["admin"],
		}),
		requireRole("mod"),
		validate("query", userSearchQuery),
		async (c) => {
			const query = c.req.valid("query");
			const { limit, page } = query;
			const [{ items, total }, counts] = await Promise.all([
				searchUsers({
					banned: query.banned === undefined ? undefined : query.banned === "1",
					limit,
					page,
					plus: query.plus === "1",
					q: query.q || undefined,
					role: query.role,
					sort: query.sort,
					staff: query.staff === "1",
				}),
				query.counts === "1" ? userCounts() : undefined,
			]);
			return c.json({
				...pageResult(items, total, { limit, page }),
				...(counts ? { counts } : {}),
			});
		}
	)
	/**
	 * GET /api/admin/users/:id — mod+. Session IPs / user agents only for
	 * admin+ viewing a lower role (see canSeeSessionDetails).
	 */
	.get(
		"/users/:id",
		describe({ summary: "User detail (sessions redacted per viewer)" }),
		requireRole("mod"),
		validate("param", idParam),
		async (c) => {
			const me = currentUser(c);
			const detail = await getUserDetail(c.req.valid("param").id, {
				id: me.id,
				role: me.role,
			});
			if (!detail) {
				throw notFound("User not found");
			}
			return c.json(detail);
		}
	)
	/** POST /api/admin/users/:id/ban { reason, expiresInDays? } — mod+ (revokes sessions). */
	.post(
		"/users/:id/ban",
		requireRole("mod"),
		rateLimit({ key: "admin.ban", max: 30, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		validate("json", banInputSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const { reason, expiresInDays } = c.req.valid("json");
			const target = await loadTarget(id);
			assertCanModerate(c, target);
			// Ban row (history) + User mirror + sessions revoked, one transaction;
			// a long ban also opens a staff vote (services/admin/ban-reviews.ts).
			const { banId, reviewId } = await banFromWebsite(actorOf(c), {
				expiresInDays: expiresInDays || undefined,
				reason,
				target: {
					id,
					label: targetLabel(target, id),
					steamId: target.steamId ?? null,
				},
			});
			return c.json({ ...ok, banId, reviewId });
		}
	)
	/**
	 * POST /api/admin/users/:id/unban { reason } — mod+. The issuer of every
	 * active ban, or root, lifts them now (website and in-game) and game
	 * servers re-read the player's `bans` section: `{ pending: false, revoked }`.
	 * Anyone else opens a staff vote instead: `{ pending: true, reviewId }`
	 * (services/admin/ban-unban.ts).
	 */
	.post(
		"/users/:id/unban",
		requireRole("mod"),
		idempotent(),
		validate("param", idParam),
		validate("json", staffReasonSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const target = await loadTarget(id);
			assertCanModerate(c, target);
			const result = await requestUnban(actorOf(c), {
				reason: c.req.valid("json").reason,
				target: {
					id,
					label: targetLabel(target, id),
					steamId: target.steamId ?? null,
				},
			});
			return c.json({ ...ok, ...result });
		}
	)
	/** POST /api/admin/users/:id/revoke-sessions { reason } — admin+. */
	.post(
		"/users/:id/revoke-sessions",
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate("json", staffReasonSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const { reason } = c.req.valid("json");
			const target = await loadTarget(id);
			assertCanModerate(c, target);
			await auth.api.revokeUserSessions({
				body: { userId: id },
				headers: c.req.raw.headers,
			});
			await logStaffAction(
				actorOf(c),
				`signed ${targetLabel(target, id)} out of all sessions (${reason})`
			);
			return c.json(ok);
		}
	)
	/**
	 * POST /api/admin/users/:id/balance { currency, amount, note? } — root
	 * (legacy master-only edit.php). The `Idempotency-Key` header is also the
	 * ledger reference, so a replay never applies twice.
	 */
	.post(
		"/users/:id/balance",
		describe({ summary: "Adjust a user's balance (root)" }),
		requireRole("root"),
		rateLimit({ key: "admin.balance", max: 30, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		validate("json", balanceInputSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const body = c.req.valid("json");
			const balances = await adjustBalance(actorOf(c), {
				...body,
				// idempotent() rejects requests without a valid key.
				idempotencyKey: c.req.header(IDEMPOTENCY_HEADER) ?? "",
				targetUserId: id,
			});
			return c.json({ balances });
		}
	);

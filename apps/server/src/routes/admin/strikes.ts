// Strikes for players and staff (#221, services/admin/strikes.ts). Mounted at
// /api/admin by ../admin.ts.
//
//   GET  /users/:id/strikes      mod   a player's strikes; a staff member's only for higher ranks
//   POST /users/:id/strikes      mod   give one (only below your own role; never the owner)
//   POST /strikes/:id/remove     mod   take one back: your own given ones, or admin and up
//   POST /strikes/:id/confirm    mod   decide the permanent ban that waits (rights on every server)
//   GET  /strikes/settings       mod   the limit and the automatic ban
//   PUT  /strikes/settings       root  change them (with a reason)
//
// The strike that reaches the limit bans for good on the normal ban path
// (services/admin/strike-ban.ts). Every change is in the staff log.
import { highestRole } from "@hype/auth";
import {
	strikeConfirmedResponse,
	strikeConfirmInputSchema,
	strikeGivenResponse,
	strikeInputSchema,
	strikeRemovedResponse,
	strikeRemoveInputSchema,
	strikeSettingsInputSchema,
	strikeSettingsResponse,
	strikesResponse,
} from "@hype/contracts/strikes";
import { Hono } from "hono";

import { type AppEnv, rateLimit, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { decideStrikeBan } from "../../services/admin/strike-ban";
import { removeStrike } from "../../services/admin/strike-remove";
import {
	getStrikeSettingsView,
	saveStrikeSettings,
} from "../../services/admin/strike-settings";
import { listStrikes } from "../../services/admin/strike-views";
import { assertMayStrike, giveStrike } from "../../services/admin/strikes";
import { actorOf, idParam, loadTarget } from "./shared";

const giveLimit = rateLimit({
	key: "admin.strike.give",
	max: 30,
	windowMs: 60_000,
});
const decideLimit = rateLimit({
	key: "admin.strike.decide",
	max: 30,
	windowMs: 60_000,
});

const strikeErrors = [
	{ code: "FORBIDDEN", status: 403 },
	{ code: "OUTSIDE_STAFF_SCOPE", status: 403 },
	{ code: "STRIKE_NOT_FOUND", status: 404 },
] as const;

export const strikeRoutes = new Hono<AppEnv>()
	.get(
		"/users/:id/strikes",
		describe({
			response: strikesResponse,
			summary: "A player's strikes, newest first",
		}),
		requireRole("mod"),
		validate("param", idParam),
		async (c) => {
			const target = await loadTarget(c.req.valid("param").id);
			return c.json(await listStrikes(actorOf(c), target));
		}
	)
	.post(
		"/users/:id/strikes",
		describe({
			errors: [
				{ code: "CANNOT_MODIFY_SELF", status: 400 },
				{ code: "NO_STEAM_ID", status: 400 },
				{ code: "FORBIDDEN", status: 403 },
				{ code: "TARGET_IMMUNE", status: 403 },
			],
			response: strikeGivenResponse,
			summary: "Give a player a strike (the limit bans for good)",
		}),
		requireRole("mod"),
		giveLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", strikeInputSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const actor = actorOf(c);
			const target = await loadTarget(id);
			assertMayStrike(actor, target);
			return c.json(
				await giveStrike(
					actor,
					{
						id,
						name: target.name,
						role: highestRole(target.role),
						// `assertMayStrike` refused a target without one.
						steamId: target.steamId ?? "",
					},
					c.req.valid("json")
				)
			);
		}
	)
	.get(
		"/strikes/settings",
		describe({
			response: strikeSettingsResponse,
			summary: "Strikes that make a permanent ban, and its off switch",
		}),
		requireRole("mod"),
		async (c) => c.json(await getStrikeSettingsView())
	)
	.put(
		"/strikes/settings",
		describe({
			response: strikeSettingsResponse,
			summary: "Change the strike settings (root, logged)",
		}),
		requireRole("root"),
		idempotent(),
		validate("json", strikeSettingsInputSchema),
		async (c) =>
			c.json(await saveStrikeSettings(actorOf(c), c.req.valid("json")))
	)
	.post(
		"/strikes/:id/remove",
		describe({
			errors: [
				...strikeErrors,
				{ code: "STRIKE_BAN_NEEDS_ADMIN", status: 403 },
				{ code: "STRIKE_REMOVED", status: 409 },
			],
			response: strikeRemovedResponse,
			summary: "Take a strike back (lifts the automatic ban it caused)",
		}),
		requireRole("mod"),
		decideLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", strikeRemoveInputSchema),
		async (c) =>
			c.json(
				await removeStrike(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json")
				)
			)
	)
	.post(
		"/strikes/:id/confirm",
		describe({
			errors: [...strikeErrors, { code: "STRIKE_NOT_WAITING", status: 409 }],
			response: strikeConfirmedResponse,
			summary: "Confirm or decline a permanent ban that waits",
		}),
		requireRole("mod"),
		decideLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", strikeConfirmInputSchema),
		async (c) =>
			c.json(
				await decideStrikeBan(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json")
				)
			)
	);

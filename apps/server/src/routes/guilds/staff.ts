// Staff side of /api/guilds, mounted at /api/guilds/admin (../guilds.ts):
// rename (mod), a new owner and disband (admin).
import {
	guildOkSchema,
	guildSummarySchema,
	staffGuildDisbandSchema,
	staffGuildOwnerSchema,
	staffGuildRenameSchema,
} from "@hype/contracts/guilds";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, objectId, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import { toSummary } from "../../services/guilds/dto";
import { leaderboardPosition } from "../../services/guilds/read";
import {
	staffDisbandGuild,
	staffNewOwner,
	staffRenameGuild,
} from "../../services/guilds/staff";

const idParam = z.object({ id: objectId });
const ok = { ok: true as const };

export const guildStaffRoutes = new Hono<AppEnv>()
	.use(requireRole("mod"))
	/** PATCH /api/guilds/admin/:id { name?, tag?, reason } (mod): rename a guild. */
	.patch(
		"/:id",
		describe({
			errors: [
				{ code: "GUILD_NOT_FOUND", status: 404 },
				{ code: "GUILD_TAG_TAKEN", status: 409 },
				{ code: "GUILD_NAME_TAKEN", status: 409 },
			],
			response: z.object({ guild: guildSummarySchema }),
			summary: "Rename a guild (staff)",
			tags: ["guilds"],
		}),
		requireRole("mod"),
		idempotent(),
		validate("param", idParam),
		validate("json", staffGuildRenameSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const guild = await staffRenameGuild(
				staffActorOf(c),
				id,
				c.req.valid("json")
			);
			return c.json({
				guild: toSummary(guild, await leaderboardPosition(guild)),
			});
		}
	)
	/** POST /api/guilds/admin/:id/owner { userId, reason } (admin): a new owner. */
	.post(
		"/:id/owner",
		describe({
			errors: [
				{ code: "ALREADY_OWNER", status: 400 },
				{ code: "GUILD_NOT_FOUND", status: 404 },
				{ code: "MEMBER_NOT_FOUND", status: 404 },
				{ code: "OWNER_NOT_BANNED", status: 409 },
				{ code: "MEMBER_BANNED", status: 409 },
			],
			response: guildOkSchema,
			summary:
				"Give a guild whose owner is banned for good to one of its members (staff)",
			tags: ["guilds"],
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate("json", staffGuildOwnerSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			await staffNewOwner(staffActorOf(c), id, c.req.valid("json"));
			return c.json(ok);
		}
	)
	/** DELETE /api/guilds/admin/:id { reason } (admin): disband a guild. */
	.delete(
		"/:id",
		describe({
			errors: [{ code: "GUILD_NOT_FOUND", status: 404 }],
			response: guildOkSchema,
			summary: "Disband a guild (staff)",
			tags: ["guilds"],
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate("json", staffGuildDisbandSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			await staffDisbandGuild(staffActorOf(c), id, c.req.valid("json").reason);
			return c.json(ok);
		}
	);

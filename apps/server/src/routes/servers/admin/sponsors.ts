// Sponsored servers on the registry (titantf/titan#672 S4, #956): staff make
// a server sponsored by a player without a ticket or order, or remove the
// sponsor (the row stays, inactive). Root only, like the sponsored server
// billing. Every action is in the staff log. The registry list shows the
// sponsor of each server (./registry).
import {
	makeSponsoredSchema,
	registrySponsorSchema,
	removeSponsorResultSchema,
	sponsorNoteSchema,
} from "@hype/contracts/staff-sponsored-servers";
import { Hono } from "hono";

import { type AppEnv, requireRole, validate } from "../../../lib/http";
import { idempotent } from "../../../lib/idempotency";
import { describe } from "../../../lib/route-meta";
import { staffActorOf } from "../../../lib/staff-audit";
import { logStaffAction } from "../../../services/admin/logs";
import { serverLabel } from "../../../services/servers/live";
import {
	adoptSponsoredServer,
	noteServerSponsor,
	removeServerSponsor,
} from "../../../services/servers/sponsored/admin";
import { idParam } from "./shared";

const dayOf = (date: Date | undefined) =>
	date ? date.toISOString().slice(0, 10) : "no end date";

export const sponsorRoutes = new Hono<AppEnv>()
	/** PUT /registry/:id/sponsor: make the server sponsored by a player. */
	.put(
		"/registry/:id/sponsor",
		describe({
			response: registrySponsorSchema,
			summary: "Make a registry server sponsored by a player",
		}),
		requireRole("root"),
		idempotent(),
		validate("param", idParam),
		validate("json", makeSponsoredSchema),
		async (c) => {
			const body = c.req.valid("json");
			const { owner, server, sponsor } = await adoptSponsoredServer(
				c.req.valid("param").id,
				body
			);
			await logStaffAction(
				staffActorOf(c),
				`made game server ${serverLabel(server)} (${String(server._id)}) sponsored by ${owner.name || "a player"} (${owner.steamId ?? ""}), plan ${body.plan}, paid until ${dayOf(body.paidUntil)}`
			);
			return c.json(sponsor);
		}
	)
	/** PATCH /registry/:id/sponsor: only the note; a paid order stays linked. */
	.patch(
		"/registry/:id/sponsor",
		describe({
			response: registrySponsorSchema,
			summary: "Change the staff note of a server's sponsor",
		}),
		requireRole("root"),
		idempotent(),
		validate("param", idParam),
		validate("json", sponsorNoteSchema),
		async (c) => {
			const { server, sponsor } = await noteServerSponsor(
				c.req.valid("param").id,
				c.req.valid("json")
			);
			await logStaffAction(
				staffActorOf(c),
				`changed the note on the sponsor (${sponsor.ownerSteamId || sponsor.ownerId}) of game server ${serverLabel(server)} (${String(server._id)})`
			);
			return c.json(sponsor);
		}
	)
	/** DELETE /registry/:id/sponsor: end the sponsor; the row is kept. */
	.delete(
		"/registry/:id/sponsor",
		describe({
			response: removeSponsorResultSchema,
			summary: "Remove the sponsor of a registry server",
		}),
		requireRole("root"),
		idempotent(),
		validate("param", idParam),
		async (c) => {
			const actor = staffActorOf(c);
			const { row, server } = await removeServerSponsor(
				c.req.valid("param").id,
				String(actor.id)
			);
			await logStaffAction(
				actor,
				`removed the sponsor (${row.steamId || String(row.userId)}) of game server ${serverLabel(server)} (${String(server._id)})`
			);
			return c.json({ removed: true });
		}
	);

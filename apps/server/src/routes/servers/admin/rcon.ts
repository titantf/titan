// RCON queue (legacy external/admin/rcon.php + _list_rcon.php). Admin+ (legacy
// also allowed moderators): arbitrary console commands on every server are
// not a moderation tool — see docs/staff-roles.md.

import { GameServerModel, ProfileModel, RconCommandModel } from "@hype/db";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../../lib/http";
import {
	currentProfile,
	currentUser,
	notFound,
	objectId,
	rateLimit,
	requireRole,
	validate,
} from "../../../lib/http";
import { idempotent } from "../../../lib/idempotency";
import { describe } from "../../../lib/route-meta";
import { logStaffAction } from "../../../services/admin/logs";
import { cleanHostname } from "../../../services/servers/format";
import { queueRconCommand } from "../../../services/servers/game";
import { getLivePings, serverLabel } from "../../../services/servers/live";
import { LINE_BREAK_RE } from "./shared";

export const rconRoutes = new Hono<AppEnv>()
	/* --------------------------------- RCON --------------------------------- */
	/**
	 * GET /rcon — online servers for the picker (live state, region DESC,
	 * hostname ASC) + the 10 most recent staff commands.
	 */
	.get("/rcon", requireRole("admin"), async (c) => {
		const nodes = await GameServerModel.find({})
			.select("address countryId region legacyId")
			.lean();
		const pings = await getLivePings(
			Date.now(),
			nodes.map((n) => n._id)
		);
		const nodeById = new Map(nodes.map((n) => [String(n._id), n]));
		const online = pings
			.map((p) => {
				const n = nodeById.get(String(p.serverId));
				return n
					? {
							address: n.address,
							countryId: n.countryId,
							hostname: cleanHostname(p.hostname),
							id: String(n._id),
							label: serverLabel(n),
							map: p.map,
							region: n.region,
						}
					: null;
			})
			.filter((x) => x !== null)
			.sort(
				(a, b) =>
					b.region.localeCompare(a.region) ||
					a.hostname.localeCompare(b.hostname)
			);
		const recent = await RconCommandModel.find({
			issuerJob: { $exists: false },
		})
			.sort({ createdAt: -1 })
			.limit(10)
			.lean();
		const issuers = await ProfileModel.find({
			userId: {
				$in: recent
					.map((r) => r.issuerUserId)
					.filter((id): id is NonNullable<typeof id> => Boolean(id)),
			},
		})
			.select("userId name avatar steamId")
			.lean();
		const issuerById = new Map(issuers.map((p) => [String(p.userId), p]));
		return c.json({
			online,
			recent: recent.map((r) => {
				const node = nodeById.get(String(r.serverId));
				const issuer = issuerById.get(String(r.issuerUserId));
				return {
					command: r.command,
					createdAt: r.createdAt,
					id: r.legacyId ?? String(r._id).slice(-6),
					issued: r.issued,
					issuer: issuer
						? {
								avatar: issuer.avatar,
								name: issuer.name,
								profileId: String(issuer._id),
								steamId: issuer.steamId,
							}
						: {
								avatar: "",
								name: "",
								profileId: null,
								steamId: r.issuerSteamId ?? "",
							},
					response: r.response,
					server: node
						? { address: node.address, label: serverLabel(node) }
						: null,
				};
			}),
		});
	})
	/** POST /rcon { serverId, command } — queue a console command (admins only). */
	.post(
		"/rcon",
		describe({ status: 201 }),
		requireRole("admin"),
		rateLimit({ key: "servers.rcon", max: 30, windowMs: 60_000 }),
		idempotent(),
		validate(
			"json",
			z.object({
				command: z
					.string()
					.trim()
					.min(1)
					.max(2000)
					// one console line per command; the plugin executes it verbatim
					.refine((s) => !LINE_BREAK_RE.test(s), "Single line only"),
				serverId: objectId,
			})
		),
		async (c) => {
			const user = currentUser(c);
			const profile = currentProfile(c);
			const { serverId, command } = c.req.valid("json");
			const server = await GameServerModel.findById(serverId)
				.select("legacyId")
				.lean();
			if (!server) {
				throw notFound("Server not found");
			}
			const doc = await queueRconCommand({
				command,
				issuerSteamId: profile.steamId,
				issuerUserId: user.id,
				serverId,
			});
			// Legacy audit row: "<name> <steamid><>" ran remote command "<cmd>" on Server #<id>
			await logStaffAction(
				{
					id: user.id,
					name: profile.name || user.name,
					steamId: profile.steamId,
				},
				`ran remote command "${command}" on Server #${server.legacyId ?? serverId}`,
				{ hostname: "RCON" }
			);
			return c.json(
				{ id: String(doc._id), message: "Command successfully sent to queue." },
				201
			);
		}
	);

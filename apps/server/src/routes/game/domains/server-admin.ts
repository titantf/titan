// Game domain router: server-admin — owned by the server-admin domain (docs/game/ARCHITECTURE.md
// §15.2). Mounted by ../index.ts at /api/game/v1 behind the Bearer server-token
// middleware (`c.get("gameServer")`).
//
//   GET /server/welcome    ?gamemode=<sm_servertype>   welcome panel text (null = none)
//   GET /server/commands   ?category&page              categories, or one category's commands
//   GET /server/content    ?page                       download/precache list (paged)
//   POST /server/staff-alert   the host's own scripts tell staff on Discord (official servers)
//   POST /server/anticheat-detections   what StAC saw a player do, for staff (official servers)
//   POST /server/staff-call    a player calls staff with !calladmin (official servers)
//   POST /server/second-address   who gets the second download address (official servers)
//   GET /servers/hop, GET /servers/hop/:id/players,
//   GET /players/:steamId64/favorite-servers   server hop (./server-hop.ts)
//
// heartbeat, rcon, seed, news and version are the foundation's v1 aliases of
// /api/servers/game/* (../aliases.ts); the plugin's write path for heartbeat,
// rcon output and seed is the outbox (`server.*` events).
import {
	AnticheatDetectionsBody,
	AnticheatDetectionsResponse,
	SecondAddressBody,
	SecondAddressResponse,
	ServerCommandsQuery,
	ServerCommandsResponse,
	ServerContentQuery,
	ServerContentResponse,
	ServerWelcomeQuery,
	ServerWelcomeResponse,
	StaffAlertBody,
	StaffAlertResponse,
	StaffCallBody,
	StaffCallResponse,
} from "@hype/game-contract";
import { Hono } from "hono";

import { HttpError, validate } from "../../../lib/http";
import { describe } from "../../../lib/route-meta";
import { recordDetections } from "../../../services/game/server-admin/anticheat-detections";
import {
	serverCommands,
	serverContent,
	welcomeText,
} from "../../../services/game/server-admin/reads";
import { postStaffAlert } from "../../../services/game/server-admin/staff-alert";
import { callStaff } from "../../../services/game/server-admin/staff-call";
import { shareSecondAddresses } from "../../../services/servers/second-address";
import { type GameEnv, gameServer, perServerLimit } from "../auth";
import { serverHopGameRoutes } from "./server-hop";

export const serverAdminGameRoutes = new Hono<GameEnv>()
	.get(
		"/server/welcome",
		perServerLimit("game.server.welcome", 120),
		validate("query", ServerWelcomeQuery),
		async (c) =>
			c.json(
				ServerWelcomeResponse.parse(
					await welcomeText(c.req.valid("query").gamemode)
				)
			)
	)
	.get(
		"/server/commands",
		perServerLimit("game.server.commands", 240),
		validate("query", ServerCommandsQuery),
		async (c) =>
			c.json(
				ServerCommandsResponse.parse(await serverCommands(c.req.valid("query")))
			)
	)
	.get(
		"/server/content",
		perServerLimit("game.server.content", 120),
		validate("query", ServerContentQuery),
		async (c) =>
			c.json(
				ServerContentResponse.parse(
					await serverContent(c.req.valid("query").page)
				)
			)
	)
	.post(
		"/server/staff-alert",
		describe({
			errors: [
				{ code: "FORBIDDEN", status: 403 },
				{ code: "ALERT_NOT_SENT", status: 503 },
			],
			response: StaffAlertResponse,
			summary: "Tell staff on Discord about the calling server (official only)",
			tags: ["game"],
		}),
		perServerLimit("game.server.staff-alert", 20),
		validate("json", StaffAlertBody),
		async (c) => {
			const server = gameServer(c);
			if (server.trust !== "official") {
				throw new HttpError(403, "FORBIDDEN", "Official servers only");
			}
			const result = await postStaffAlert(server, c.req.valid("json"));
			// The script then uses its own way to reach staff.
			if (result === "off" || result === "failed") {
				throw new HttpError(503, "ALERT_NOT_SENT", "Discord did not take it");
			}
			return c.json(StaffAlertResponse.parse({ ok: true }));
		}
	)
	.post(
		"/server/anticheat-detections",
		describe({
			errors: [
				{ code: "FORBIDDEN", status: 403 },
				{ code: "ALERT_NOT_SENT", status: 503 },
			],
			response: AnticheatDetectionsResponse,
			summary:
				"What the anti-cheat saw one player do: kept for staff, who get one alert (official only)",
			tags: ["game"],
		}),
		perServerLimit("game.server.anticheat-detections", 60),
		validate("json", AnticheatDetectionsBody),
		async (c) => {
			const server = gameServer(c);
			if (server.trust !== "official") {
				throw new HttpError(403, "FORBIDDEN", "Official servers only");
			}
			// Kept either way; the host sends the same report again until staff know.
			if ((await recordDetections(server, c.req.valid("json"))) === "off") {
				throw new HttpError(503, "ALERT_NOT_SENT", "Nowhere to post alerts");
			}
			return c.json(AnticheatDetectionsResponse.parse({ ok: true }));
		}
	)
	.post(
		"/server/staff-call",
		describe({
			errors: [
				{ code: "FORBIDDEN", status: 403 },
				{ code: "NOT_PRESENT", status: 403 },
			],
			response: StaffCallResponse,
			summary: "A player on the calling server asks for staff (official only)",
			tags: ["game"],
		}),
		perServerLimit("game.server.staff-call", 30),
		validate("json", StaffCallBody),
		async (c) => {
			const server = gameServer(c);
			if (server.trust !== "official") {
				throw new HttpError(403, "FORBIDDEN", "Official servers only");
			}
			return c.json(
				StaffCallResponse.parse(await callStaff(server, c.req.valid("json")))
			);
		}
	)
	.post(
		"/server/second-address",
		describe({
			errors: [{ code: "FORBIDDEN", status: 403 }],
			response: SecondAddressResponse,
			summary:
				"Share who gets the second download address, and read the list of all servers (official only)",
			tags: ["game"],
		}),
		perServerLimit("game.server.second-address", 60),
		validate("json", SecondAddressBody),
		async (c) => {
			if (gameServer(c).trust !== "official") {
				throw new HttpError(403, "FORBIDDEN", "Official servers only");
			}
			return c.json(
				SecondAddressResponse.parse(
					await shareSecondAddresses(c.req.valid("json"))
				)
			);
		}
	)
	.route("/", serverHopGameRoutes);

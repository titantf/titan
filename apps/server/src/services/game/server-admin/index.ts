// Game domain: server-admin — owned by the server-admin domain (docs/game/ARCHITECTURE.md §15.2).
//
// Events: admin.log, admin.ban, admin.unban, admin.anticheat.ban,
// admin.anticheat.ipban, admin.comms, admin.ip.ban, admin.ip.unban, admin.strike,
// admin.presence [admin],
// server.heartbeat, server.changing, server.map, server.round, server.player
// (live status, ./status.ts) and
// server.rcon.ack [session, server-scoped], server.seed [social].
// Sections: roles, bans, shadowBan, comms (private). Server sections: server, version, sponsor,
// welcome, commands, content, ipbans, banlifts. Read endpoints live in
// routes/game/domains/server-admin.ts; heartbeat/rcon/seed/news/version keep
// their v1 aliases (routes/game/aliases.ts, foundation).
//
// Exported to other domains (§15.2):
// - `loadRoles(input)`: the `roles` body of a player (flags/immunity/site role);
// - `staffRights(steamId, userId)`: in-game staff rights (ban/unban/root).
import { registerAnticheatEvents } from "./anticheat";
import { registerBanEvents } from "./bans";
import { registerCommsEvents } from "./comms";
import { registerIpBanEvents } from "./ip-ban-events";
import { registerAdminLog } from "./log";
import { registerServerOps } from "./ops";
import { registerAdminPresence } from "./presence";
import { registerServerAdminSections } from "./sections";
import { registerServerStatus } from "./status";
import { registerStrikeEvents } from "./strikes";

export { loadRoles, staffRights } from "./roles";

/** Register the server-admin domain's handlers. */
export function register(): void {
	registerAdminLog();
	registerAdminPresence();
	registerBanEvents();
	registerAnticheatEvents();
	registerIpBanEvents();
	registerCommsEvents();
	registerStrikeEvents();
	registerServerOps();
	registerServerStatus();
	registerServerAdminSections();
}

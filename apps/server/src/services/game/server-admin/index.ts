// Game domain: server-admin — owned by the server-admin domain (docs/game/ARCHITECTURE.md §15.2).
//
// Events: admin.log, admin.ban, admin.unban [admin], server.heartbeat,
// server.map, server.round, server.player (live status, ./status.ts) and
// server.rcon.ack [session, server-scoped], server.seed [social].
// Sections: roles, bans (private). Server sections: server, version, sponsor,
// welcome, commands, content. Read endpoints live in
// routes/game/domains/server-admin.ts; heartbeat/rcon/seed/news/version keep
// their v1 aliases (routes/game/aliases.ts, foundation).
//
// Exported to other domains (§15.2):
// - `loadRoles(input)`: the `roles` body of a player (flags/immunity/site role);
// - `staffRights(steamId, userId)`: in-game staff rights (ban/unban/root).
import { registerBanEvents } from "./bans";
import { registerAdminLog } from "./log";
import { registerServerOps } from "./ops";
import { registerServerAdminSections } from "./sections";
import { registerServerStatus } from "./status";

export { loadRoles, staffRights } from "./roles";

/** Register the server-admin domain's handlers. */
export function register(): void {
	registerAdminLog();
	registerBanEvents();
	registerServerOps();
	registerServerStatus();
	registerServerAdminSections();
}

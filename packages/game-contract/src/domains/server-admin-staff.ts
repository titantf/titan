// Domain contract: server-admin, staff activity for admin XP (#1164).
//
// - `admin.log` carries `action` (ADMIN_LOG_ACTIONS) when titan-admin can tell
//   what a logged staff action was: the stock basecomm mute / gag / silence
//   lines, the basecommands kick line and titan-admin's own `sm_warn`. Bans
//   already have their own events (`admin.ban`, `admin.ip.ban`);
// - `admin.presence` [admin, server-scoped]: every 5 minutes while staff
//   with admin flags are in game, titan-admin reports who they are, their
//   flags, team, idle state and how long they were active (in game, not
//   idle, one other human on), and how many humans are on the server. The
//   API counts active admin time from it.
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import { SteamId64 } from "../common";
import { defineEvent } from "../registry";

/**
 * What a logged staff action was (`admin.log {kind: action}`), when the
 * plugin can tell: the exact LogAction lines of basecomm (`"<admin>" muted
 * "<target>"`, gagged, silenced and their un- forms), basecommands
 * (`"<admin>" kicked "<target>"`) and titan-admin's `sm_warn`
 * (`"<admin>" warned "<target>"`). A silence is a mute and a gag at once.
 */
export const ADMIN_LOG_ACTIONS = [
	"gag",
	"kick",
	"mute",
	"silence",
	"ungag",
	"unmute",
	"unsilence",
	"warn",
] as const;
export type AdminLogAction = (typeof ADMIN_LOG_ACTIONS)[number];

/** Seconds between two `admin.presence` reports. */
export const ADMIN_PRESENCE_INTERVAL_SECONDS = 300;
/** titan-admin looks at the staff in game this often within a report window. */
export const ADMIN_PRESENCE_SAMPLE_SECONDS = 30;
/** Humans on the server, the staff member included, for their time to count (one other player). */
export const ADMIN_PRESENCE_MIN_HUMANS = 2;

/** Upper bound of the seconds fields: one window plus a late timer. */
const WINDOW_SECONDS_MAX = ADMIN_PRESENCE_INTERVAL_SECONDS * 2;

export const AdminPresenceStaff = z
	.object({
		/**
		 * Seconds of the window they were in game, not idle (idlesystem; every
		 * in-game sample counts without it) and with at least
		 * `ADMIN_PRESENCE_MIN_HUMANS` humans on the server. Counted every
		 * `ADMIN_PRESENCE_SAMPLE_SECONDS`.
		 */
		activeSeconds: z.number().int().min(0).max(WINDOW_SECONDS_MAX),
		/** SourceMod admin flag letters the player has in game now (Titan+ `r`/`t` included). */
		flags: z.string().max(26),
		/** Idle now (idlesystem); null when the server can not tell (idlesystem not loaded). */
		idle: z.boolean().nullable(),
		/** Seconds of this report's window they were in game (at most the interval, less after a join). */
		seconds: z.number().int().min(0).max(WINDOW_SECONDS_MAX),
		steamId: SteamId64,
		/** 0 unassigned, 1 spectator, 2 RED, 3 BLU. */
		team: z.number().int().min(0).max(3),
	})
	.strict();
export type AdminPresenceStaffEntry = z.infer<typeof AdminPresenceStaff>;

export const AdminPresencePayload = z
	.object({
		/** Humans in game now, staff included (bots, SourceTV and replay are not). */
		humans: z.number().int().min(0).max(101),
		/** In-game players with an admin flag (`b` admin, `o` moderator or `z` root). */
		staff: z.array(AdminPresenceStaff).min(1).max(101),
	})
	.strict();

export const adminPresence = defineEvent({
	class: "admin",
	description:
		"Staff on the server (#1164): every 5 minutes (`ADMIN_PRESENCE_INTERVAL_SECONDS`) while players with admin flag `b`, `o` or `z` are in game, titan-admin lists them with their flags, team, idle state (idlesystem; null without it), the seconds of the window they were in game and `activeSeconds`, the part of it they were not idle with at least `ADMIN_PRESENCE_MIN_HUMANS` humans on (sampled every `ADMIN_PRESENCE_SAMPLE_SECONDS`), plus the humans on the server now. A listed player's `activeSeconds` count as active admin time when the API finds a staff grant (or staff site role) that covers this server; `active` is how many players that was. Feeds admin XP (`server_time`).",
	domain: "server-admin",
	emitters: ["titan-admin"],
	limits: { perServerPerMinute: 2 },
	payload: AdminPresencePayload,
	result: z.object({ active: z.number().int().min(0) }).strict(),
	serverScoped: true,
	type: "admin.presence",
});

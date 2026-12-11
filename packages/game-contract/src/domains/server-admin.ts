// Domain contract: server-admin — owned by the server-admin domain (ARCHITECTURE.md §15.2).
//
// Server operations, roles and bans (§9.3 item 7, §12, §13):
// - events `admin.log`, `admin.ban`, `admin.unban` [admin; official servers only]:
//   the actor is the event's player (role + presence on the calling server are
//   checked server-side, the actor is notified of every ban in their name);
// - server-operation events `server.heartbeat` and `server.rcon.ack`
//   (server-scoped) and `server.seed` (the requesting player). They are the
//   outbox-backed write path of the v1 heartbeat / rcon / seed endpoints (§8):
//   `titan-api` exposes no POST to other plugins, so `titan-server` emits them;
//   the handlers call the same `services/servers/game.ts` functions;
// - snapshot sections `roles` and `bans` (private);
// - server sections `server`, `version`, `sponsor`, `welcome`, `commands`, `content`;
// - read endpoints `GET /server/welcome`, `GET /server/commands`,
//   `GET /server/content` (heartbeat, rcon, seed, news and version keep their
//   v1 aliases of `/api/servers/game/*`).
//
// The website `Ban` is authoritative. Until SourceBans++ is retired at
// cutover `titan-admin` mirrors `SBPP_OnBanPlayer` into `admin.ban`.
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import {
	cleanString,
	ObjectIdString,
	optionalText,
	SteamId64,
	UnixSeconds,
} from "../common";
import {
	defineEvent,
	defineSection,
	defineServerSection,
	EmptyResult,
} from "../registry";

/** Domain key. */
export const serverAdminDomain = "server-admin" as const;

/* --------------------------------- limits ---------------------------------- */

/** Longest in-game ban (10 years, in minutes); 0 = permanent. */
export const ADMIN_BAN_MAX_MINUTES = 5_256_000;
/**
 * Longest ban an in-game event may write (7 days, in minutes). Longer and
 * permanent in-game bans are capped to it; extending them is a website action
 * (a compromised server token can not ban anyone for good, §9.3 item 7).
 */
export const ADMIN_INGAME_BAN_MAX_MINUTES = 7 * 24 * 60;
/** The actor's session on the calling server must be at least this old (seconds). */
export const ADMIN_ACTOR_MIN_SESSION_SECONDS = 120;
/** In-game bans one actor may issue per rolling hour. */
export const ADMIN_BANS_PER_ACTOR_PER_HOUR = 10;
/** A ban target must be on the calling server or have left it less than this ago (§9.3). */
export const ADMIN_BAN_TARGET_WINDOW_SECONDS = 3600;
/** Heartbeats older than this when received are acknowledged but not recorded. */
export const HEARTBEAT_STALE_SECONDS = 180;
/** Stored RCON output (the event payload limit is 8 KB). */
export const RCON_RESPONSE_MAX = 4000;
/** Page sizes of the read endpoints (each page fits the plugin's 16 KB read cache). */
export const SERVER_COMMANDS_PAGE_SIZE = 20;
export const SERVER_CONTENT_PAGE_SIZE = 80;
/** Titan+ perks in game are SourceMod flags custom4 (`r`) and custom6 (`t`). */
export const PLUS_GAME_FLAGS = "rt";

/** `admin.log` kinds: a staff action (`LogAction`) or a fail-open ban check (§7.5). */
export const ADMIN_LOG_KINDS = ["action", "banCheckSkipped"] as const;
export type AdminLogKind = (typeof ADMIN_LOG_KINDS)[number];

/** Where a ban came from: the titan-admin commands / basebans forwards, or the SBPP mirror. */
export const ADMIN_BAN_SOURCES = ["titan", "sbpp"] as const;

/** Content file kinds of `GET /server/content` (legacy `file.type`). */
export const CONTENT_FILE_TYPES = [
	"sound",
	"model",
	"material",
	"generic",
] as const;
export type ContentFileType = (typeof CONTENT_FILE_TYPES)[number];

/* --------------------------------- events ---------------------------------- */

export const AdminLogPayload = z
	.object({
		kind: z.enum(ADMIN_LOG_KINDS),
		/** The `LogAction` text (or a short reason for `banCheckSkipped`). */
		message: cleanString(512),
		/** Display name of the actor at the time. */
		name: optionalText(64),
		/** Player the action targeted, when there was one. */
		targetSteamId: SteamId64.nullable().default(null),
	})
	.strict()
	.refine((p) => p.kind === "banCheckSkipped" || p.message.length > 0, {
		message: "message is required",
	});

export const adminLog = defineEvent({
	class: "admin",
	description:
		"Staff action logged in game (`OnLogAction`) → admin `ServerLog` (status optional), or a fail-open ban check while the API was degraded (`kind: banCheckSkipped`, reviewable on the website). The actor is the event's player.",
	domain: "server-admin",
	emitters: ["titan-admin"],
	limits: { perPlayerPerMinute: 60, perServerPerMinute: 600 },
	payload: AdminLogPayload,
	result: z.object({ logId: ObjectIdString.nullable() }).strict(),
	type: "admin.log",
});

export const AdminBanPayload = z
	.object({
		/** Minutes; 0 = permanent. */
		minutes: z.number().int().min(0).max(ADMIN_BAN_MAX_MINUTES),
		/** Display name of the actor at the time. */
		name: optionalText(64),
		reason: cleanString(256).refine((s) => s.length > 0, "reason is required"),
		source: z.enum(ADMIN_BAN_SOURCES).default("titan"),
		targetName: optionalText(64),
		targetSteamId: SteamId64,
	})
	.strict();

export const AdminBanResult = z
	.object({
		banId: ObjectIdString,
		/** The requested length was capped to `ADMIN_INGAME_BAN_MAX_MINUTES`. */
		capped: z.boolean().default(false),
		expiresAt: UnixSeconds.nullable(),
		permanent: z.boolean(),
	})
	.strict();

export const adminBan = defineEvent({
	class: "admin",
	description:
		"In-game ban by the event's player (the actor). Requires the ban right (`User.role` ≥ mod or SourceMod flag `d`/`z` from the core `RoleGrant`, the single staff record that `User.role` is derived from), the actor's session on the calling server open for at least 2 min (`ADMIN_ACTOR_MIN_SESSION_SECONDS`), the target on that server now or less than 1 h ago, and at most 10 in-game bans per actor and hour (`RATE_LIMITED`). Permanent or longer bans are capped to 7 days (`ADMIN_INGAME_BAN_MAX_MINUTES`; the result says `capped`); extending them is a website action. Writes the authoritative website `Ban`, mirrors it onto `User.banned*`, revokes the target's web sessions, logs a `ServerLog` and notifies the actor (notification + optional Discord webhook `GAME_ADMIN_DISCORD_WEBHOOK`).",
	domain: "server-admin",
	emitters: ["titan-admin"],
	limits: { perPlayerPerMinute: 10, perServerPerMinute: 60 },
	payload: AdminBanPayload,
	result: AdminBanResult,
	type: "admin.ban",
});

export const AdminUnbanPayload = z
	.object({
		name: optionalText(64),
		reason: optionalText(256),
		targetSteamId: SteamId64,
	})
	.strict();

export const adminUnban = defineEvent({
	class: "admin",
	description:
		"In-game unban by the event's player (the actor; `User.role` ≥ admin or flag `e`/`z`). Revokes the target's active bans issued by the actor themself and clears `User.banned*` when no other ban remains; bans issued by someone else or on the website must be lifted on the website (`WEB_UNBAN_REQUIRED`). The target need not be present.",
	domain: "server-admin",
	emitters: ["titan-admin"],
	limits: { perPlayerPerMinute: 10, perServerPerMinute: 60 },
	payload: AdminUnbanPayload,
	result: z.object({ revoked: z.number().int().min(0) }).strict(),
	type: "admin.unban",
});

const count = z.number().int().min(0).max(1000).default(0);

export const HeartbeatPlayer = z
	.object({
		class: z.number().int().min(0).max(9).default(0),
		/** Display name (plugins from Dec 2026; older ones omit it). */
		name: optionalText(64),
		score: z.number().int().min(-100_000).max(1_000_000).default(0),
		sessionTime: z.number().int().min(0).max(31_536_000).default(0),
		steamId: SteamId64,
		team: z.number().int().min(0).max(3).default(0),
	})
	.strict();

/**
 * titan-api's outbox health (`TitanAPI_GetOutboxStats`), optional for older
 * plugins: rows waiting, age of the oldest one, rows dead-lettered (dropped
 * locally: expired, overflow, merged…) in the last 24 h and the breaker state.
 */
export const HeartbeatOutbox = z
	.object({
		breaker: z.enum(["online", "degraded", "misconfigured"]).default("online"),
		deadLetter24h: z.number().int().min(0).max(10_000_000).default(0),
		depth: z.number().int().min(0).max(10_000_000).default(0),
		oldestAgeS: z.number().int().min(0).max(31_536_000).default(0),
	})
	.strict();

export const ServerHeartbeatPayload = z
	.object({
		bots: count,
		connecting: count,
		currentWave: count,
		gameVersion: optionalText(32),
		hostname: optionalText(128),
		locked: z.boolean().default(false),
		map: optionalText(128),
		mission: optionalText(128),
		outbox: HeartbeatOutbox.optional(),
		playerList: z.array(HeartbeatPlayer).max(101).default([]),
		players: count,
		pluginVersion: optionalText(32),
		slots: count,
		smVersion: optionalText(32),
		/** "In Round" | "In Wave" | "Waiting" | "Setup" (legacy free text). */
		status: optionalText(64),
		totalWaves: count,
	})
	.strict();

export const serverHeartbeat = defineEvent({
	class: "session",
	description:
		"Full status snapshot: the reconcile of the live document (`ServerLive`, docs/game/SERVER-STATUS.md), every 5 minutes (60 s on plugins without the `server.map` / `server.round` / `server.player` events). Calls `recordHeartbeat` (fixes a missed join or leave) and refreshes the listed players' `GamePresence.lastSeenAt` (same effect as `POST /heartbeat`). One received more than 180 s after `occurredAt` (an outage backlog) only raises that time's `server_stat` sample to its counts, so the backlog's `session.start`s are corroborated against the count of their own time. `pingId` is the live document id.",
	domain: "server-admin",
	emitters: ["titan-server"],
	limits: { perServerPerMinute: 12 },
	payload: ServerHeartbeatPayload,
	result: z
		.object({
			pingId: ObjectIdString.nullable(),
			players: z.number().int().min(0),
			recorded: z.boolean(),
		})
		.strict(),
	serverScoped: true,
	type: "server.heartbeat",
});

export const serverSeed = defineEvent({
	class: "social",
	description:
		"`!seed`: the event's player asks for more players (legacy `heartbeat_seed`). Calls `createSeed`; a request inside the server-side cooldown is `rejected COOLDOWN`.",
	domain: "server-admin",
	emitters: ["titan-server"],
	immediate: true,
	limits: { perPlayerPerMinute: 2, perServerPerMinute: 4 },
	payload: z.object({}).strict(),
	result: z.object({ seedId: ObjectIdString }).strict(),
	type: "server.seed",
});

export const ServerRconAckPayload = z
	.object({
		commandId: ObjectIdString,
		/** `ServerCommandEx` output; `gs_…` tokens are redacted before storage. */
		response: z.string().max(RCON_RESPONSE_MAX * 2),
	})
	.strict();

export const serverRconAck = defineEvent({
	class: "session",
	description:
		"Output of an RCON command claimed with `GET /rcon` (legacy `UPDATE rcon SET issued, response`). Calls `ackRconCommand` (owner-checked); server tokens are redacted. An unknown or already acknowledged command is `rejected NOT_FOUND`.",
	domain: "server-admin",
	emitters: ["titan-server"],
	limits: { perServerPerMinute: 120 },
	payload: ServerRconAckPayload,
	result: EmptyResult,
	serverScoped: true,
	type: "server.rcon.ack",
});

/* -------------------------------- sections --------------------------------- */

export const RolesSection = z
	.object({
		/** Earliest expiry of the grants that make up `flags` (null = permanent / none). */
		expiresAt: UnixSeconds.nullable(),
		/** SourceMod admin flag letters (a–z), merged from every active grant. */
		flags: z.string(),
		/** Admin group to look up (legacy `FindAdmGroup(flags)`); "" = apply `flags`. */
		group: z.string(),
		immunity: z.number().int().min(0).max(100),
		/** Website role (`user | mod | admin | root`), always present. */
		siteRole: z.string(),
	})
	.strict();

export const rolesSection = defineSection({
	description:
		"SourceMod admin flags of the player: active core `RoleGrant` (legacy `role` table; the single staff record written by /admin/staff, `User.role` derived from it by `syncRoleGrant`) + site role fallback + Titan+ (`rt` while `plusUntil` is in the future). Applied by `titan-admin` in `OnClientPreAdminCheck`.",
	domain: "server-admin",
	name: "roles",
	schema: RolesSection,
	visibility: "private",
});

export const BansSection = z
	.object({
		active: z
			.object({
				banId: z.string(),
				expiresAt: UnixSeconds.nullable(),
				permanent: z.boolean(),
				reason: z.string(),
			})
			.strict()
			.nullable(),
		/** Same as `active !== null` (a flat getter can tell "no ban" from "not loaded"). */
		banned: z.boolean(),
	})
	.strict();

export const bansSection = defineSection({
	description:
		"Active website ban of the player (`Ban`, authoritative; falls back to `User.banned`). Enforced by `titan-admin` at join and on every update.",
	domain: "server-admin",
	name: "bans",
	schema: BansSection,
	visibility: "private",
});

export const ServerInfoSection = z
	.object({
		address: z.string(),
		capabilities: z.array(z.string()),
		countryId: z.string(),
		name: z.string(),
		region: z.string(),
		tags: z.array(z.string()),
		trust: z.string(),
	})
	.strict();

export const serverInfoSection = defineServerSection({
	description:
		"The calling `GameServer` (name, address, region, tags, trust tier, capabilities). Plugins read `server.trust` before emitting `admin.*` (official only).",
	domain: "server-admin",
	name: "server",
	schema: ServerInfoSection,
});

export const VersionSection = z
	.object({
		build: z.number().int().min(0),
		buildName: z.string(),
		commit: z.string(),
		major: z.number().int().min(0),
		minor: z.number().int().min(0),
		required: z.boolean(),
		revision: z.number().int().min(0),
		version: z.string(),
	})
	.strict();

export const versionSection = defineServerSection({
	description:
		"Plugin build to deploy (`GameVersion`, legacy `updates`); same data as `GET /version`.",
	domain: "server-admin",
	name: "version",
	schema: VersionSection,
});

export const SponsorSection = z
	.object({
		active: z.boolean(),
		name: z.string(),
		steamId: z.string(),
	})
	.strict();

export const sponsorSection = defineServerSection({
	description:
		"Startup sponsor of this server: the active `StartupOrder` whose `ip` matches the calling server's address (legacy matched the public IP).",
	domain: "server-admin",
	name: "sponsor",
	schema: SponsorSection,
});

export const WelcomeSection = z
	.object({
		/** Fallback welcome text (gamemode "default"); per gamemode via `GET /server/welcome`. */
		text: z.string(),
		rev: z.string(),
	})
	.strict();

export const welcomeSection = defineServerSection({
	description:
		"Welcome panel: default text and a rev over every `GameWelcome` row. The per-gamemode text is `GET /server/welcome?gamemode=<sm_servertype>`.",
	domain: "server-admin",
	name: "welcome",
	schema: WelcomeSection,
});

export const CommandsSection = z
	.object({ categories: z.number().int().min(0), rev: z.string() })
	.strict();

export const commandsSection = defineServerSection({
	description:
		"Rev of the in-game command reference (`ServerCommand`); the list is `GET /server/commands`.",
	domain: "server-admin",
	name: "commands",
	schema: CommandsSection,
});

export const ContentSection = z
	.object({ files: z.number().int().min(0), rev: z.string() })
	.strict();

export const contentSection = defineServerSection({
	description:
		"Rev of the download/precache list (`GameContentFile`, legacy `file`); the list is `GET /server/content`.",
	domain: "server-admin",
	name: "content",
	schema: ContentSection,
});

/* ------------------------------ read endpoints ----------------------------- */

export const ServerWelcomeQuery = z
	.object({ gamemode: z.string().trim().max(64).default("") })
	.strict();

export const ServerWelcomeResponse = z
	.object({ gamemode: z.string(), text: z.string().nullable() })
	.strict();

export const ServerCommandsQuery = z
	.object({
		category: z.string().trim().max(64).optional(),
		page: z.coerce.number().int().min(1).max(1000).default(1),
	})
	.strict();

export const ServerCommandItem = z
	.object({ alias: z.string(), command: z.string(), description: z.string() })
	.strict();

export const ServerCommandsResponse = z
	.object({
		categories: z.array(z.string()),
		category: z.string().nullable(),
		items: z.array(ServerCommandItem),
		page: z.number().int(),
		pages: z.number().int(),
		rev: z.string(),
	})
	.strict();

export const ServerContentQuery = z
	.object({ page: z.coerce.number().int().min(1).max(1000).default(1) })
	.strict();

export const ContentFileItem = z
	.object({
		download: z.boolean(),
		path: z.string(),
		precache: z.boolean(),
		type: z.enum(CONTENT_FILE_TYPES),
	})
	.strict();

export const ServerContentResponse = z
	.object({
		items: z.array(ContentFileItem),
		page: z.number().int(),
		pages: z.number().int(),
		rev: z.string(),
	})
	.strict();

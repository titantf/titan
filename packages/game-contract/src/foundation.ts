// Foundation event types and snapshot sections (ARCHITECTURE.md §4.5, §6, §13).
import { z } from "zod";

import {
	CounterKey,
	cleanString,
	EventId,
	ObjectIdString,
	optionalText,
	SteamId64,
	UnixSeconds,
} from "./common";
import { LIMITS } from "./envelope/limits";
import {
	defineCounterPrefix,
	defineEvent,
	defineSection,
	EmptyResult,
} from "./registry";

/* -------------------------------- settings --------------------------------- */

const flag = z.boolean();
const small = z.number().int().min(0).max(1000);

/**
 * In-game settings (`Profile.gameSettings`, camelCase as in `core.ts`).
 * `player.settings.set` patches any subset; the `settings` section returns all.
 */
export const GAME_SETTINGS_SHAPE = {
	autoConvert: flag,
	botChat: flag,
	challengeNotifications: flag,
	chatBubbles: flag,
	chatPrefix: z.string().max(32),
	connectNotifications: flag,
	dropGems: small,
	dropLucky: small,
	dropXp: small,
	globalChat: flag,
	helpMenu: flag,
	hideChat: flag,
	hideEffects: flag,
	installed: flag,
	itemNotifications: flag,
	jobProgress: flag,
	jobStats: flag,
	levelHud: small,
	levelHudAnimation: small,
	levelHudPercent: flag,
	levelTiers: small,
	levelUpNotifications: small,
	loadoutPreset: small,
	logo: flag,
	missionProgress: flag,
	missionStats: flag,
	missions: flag,
	mute: flag,
	pyroVision: flag,
	questNotifications: flag,
	radioVolume: z.number().int().min(10).max(100),
	reanimators: small,
	reloadConsumable: flag,
	roundNotifications: flag,
	shortChatPrefix: flag,
	snow: flag,
	spectators: small,
	supplyFaucets: flag,
	syncNotifications: flag,
	tankNotifications: flag,
	targetHud: flag,
	targetHudColor: z.string().max(16),
	targetHudSpawn: flag,
	thirdPerson: flag,
	tips: flag,
	unreadNotifications: flag,
	volume: z.number().int().min(0).max(100),
	waveNotifications: flag,
} as const;

export type GameSettingKey = keyof typeof GAME_SETTINGS_SHAPE;
export const GAME_SETTING_KEYS = Object.keys(
	GAME_SETTINGS_SHAPE
) as GameSettingKey[];

export const GameSettingsSchema = z.object(GAME_SETTINGS_SHAPE);
export type GameSettings = z.infer<typeof GameSettingsSchema>;

/** Booleans may arrive as 0/1 from SourcePawn (`TitanAPI_SetSetting(client, key, int)`). */
const flagInput = z
	.union([z.boolean(), z.literal(0), z.literal(1)])
	.transform((v) => v === true || v === 1);

const PATCH_SHAPE = Object.fromEntries(
	Object.entries(GAME_SETTINGS_SHAPE).map(([key, schema]) => [
		key,
		(schema === flag ? flagInput : schema).optional(),
	])
) as {
	[K in GameSettingKey]: z.ZodOptional<
		(typeof GAME_SETTINGS_SHAPE)[K] extends typeof flag
			? typeof flagInput
			: (typeof GAME_SETTINGS_SHAPE)[K]
	>;
};

export const GameSettingsPatchSchema = z
	.object(PATCH_SHAPE)
	.strict()
	.refine((p) => Object.keys(p).length > 0, "Empty patch");

/* --------------------------------- events ---------------------------------- */

export const SessionStartPayload = z.object({
	country: optionalText(3),
	ip: z
		.string()
		.max(64)
		.regex(/^[0-9a-fA-F.:]*$/u, "Invalid ip")
		.default(""),
	map: optionalText(128),
	name: optionalText(64),
	/** Must equal the envelope's `sessionId` and id (`<installId>:<seq>`). */
	sessionId: EventId,
	team: z.number().int().min(0).max(3).default(0),
});

export const sessionStart = defineEvent({
	class: "session",
	description:
		"A human connected (not a map-change reconnect). Ensures User + Profile (`ensureGamePlayer`), opens the connection-scoped presence, writes `ServerConnect` and the profile presence fields.",
	domain: "foundation",
	emitters: ["titan-api"],
	payload: SessionStartPayload,
	result: z.object({ userId: ObjectIdString }),
	type: "session.start",
});

export const sessionEnd = defineEvent({
	class: "session",
	description:
		"The connection ended (disconnect, map-change timeout, plugin reload). Closes the presence and writes `ServerDisconnect`.",
	domain: "foundation",
	emitters: ["titan-api"],
	payload: z.object({
		map: optionalText(128),
		reason: optionalText(128),
		sessionId: EventId,
		sessionSeconds: z.number().int().min(0).max(31_536_000).default(0),
	}),
	result: EmptyResult,
	type: "session.end",
});

export const playerSettingsSet = defineEvent({
	class: "settings",
	description:
		"Patch of in-game settings (only changed keys). Last-write-wins per key against `Profile.gameSettingsUpdatedAt`, so a replay never overwrites a newer website edit.",
	domain: "foundation",
	emitters: ["titan-players", "titan-chat", "titan-api"],
	limits: { perPlayerPerMinute: 60 },
	payload: z.object({ patch: GameSettingsPatchSchema }),
	result: z.object({
		applied: z.array(z.string()),
		ignored: z.array(z.string()),
	}),
	type: "player.settings.set",
});

export const CounterEntry = z.object({
	delta: z.number().int().min(-1_000_000_000).max(1_000_000_000),
	key: CounterKey,
});

export const countersDelta = defineEvent({
	class: "progress",
	description:
		"Flushed hot counters of one player (`TitanAPI_AddCounter`). Entries are grouped by prefix and applied by the prefix handlers inside the event transaction. Unknown or foreign keys are skipped (`ignored`), over-limit deltas are clamped (`clamped`). Never retried for business reasons.",
	domain: "foundation",
	emitters: ["titan-api"],
	payload: z
		.object({
			counters: z.array(CounterEntry).min(1).max(LIMITS.maxCountersPerEvent),
			from: UnixSeconds,
			to: UnixSeconds,
		})
		.refine((p) => p.from <= p.to, "from > to"),
	result: z.object({
		clamped: z.array(z.string()),
		ignored: z.array(z.string()),
	}),
	type: "counters.delta",
});

export const debugEcho = defineEvent({
	class: "debug",
	description:
		"Self-test event of `sm_titanapi_selftest` (dev servers only). Echoes the payload.",
	domain: "foundation",
	emitters: ["titan-api"],
	payload: z.object({
		data: z.string().max(512).default(""),
		n: z.number().int().min(0).max(1_000_000).default(0),
	}),
	result: z.object({ data: z.string(), n: z.number().int() }),
	type: "debug.echo",
});

/* -------------------------------- counters --------------------------------- */

export const debugCounterPrefix = defineCounterPrefix({
	cap: { burst: 1_000_000, perDay: 1_000_000_000, perMinute: 1_000_000 },
	description:
		"Self-test counters of `sm_titanapi_selftest` (`debug:<name>`). Summed into `GamePlayerState.debugCounters` on `dev` servers only; ignored elsewhere.",
	domain: "foundation",
	examples: ["debug:echo", "debug:selftest"],
	prefix: "debug",
});

/* -------------------------------- sections --------------------------------- */

export const ProfileSectionSchema = z.object({
	/** True while it is the player's birthday in their own time zone (chat badge). */
	birthday: z.boolean(),
	country: z.string(),
	/** Profile status text (legacy `description`). */
	description: z.string(),
	joinedAt: UnixSeconds.nullable(),
	level: z.number().int().min(1),
	/** 0..1 progress inside the current level. */
	levelProgress: z.number().min(0).max(1),
	name: z.string(),
	plus: z.object({ active: z.boolean(), expiresAt: UnixSeconds.nullable() }),
	score: z.number(),
	siteRole: z.string(),
	steamId: SteamId64,
	/**
	 * The title the player holds right now (a title of the day or a region
	 * owner title): the chat tag before the name. `name` is "" without one,
	 * `color` is the tag's RRGGBB, `xpBoostPct` the holder's XP bonus in
	 * percent on top of every other boost (0 = none).
	 */
	title: z.object({
		color: z.string(),
		name: z.string(),
		xpBoostPct: z.number().int().min(0),
	}),
	userId: ObjectIdString,
});
export type ProfileSection = z.infer<typeof ProfileSectionSchema>;

export const profileSection = defineSection({
	description:
		"Identity, XP score and level (from the reward kernel's `levelForScore`), site role, Titan+ status, whether today is the player's birthday and the title they hold right now.",
	domain: "foundation",
	name: "profile",
	schema: ProfileSectionSchema,
	visibility: "public",
});

export const settingsSection = defineSection({
	description: "Every `Profile.gameSettings` key (camelCase).",
	domain: "foundation",
	name: "settings",
	schema: GameSettingsSchema,
	visibility: "private",
});

/** Text helper re-exported for domains (bounded, cleaned). */
export const text = cleanString;

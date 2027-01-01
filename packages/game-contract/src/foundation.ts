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
import { LOADOUT_PRESET_MAX } from "./domains/items-slots";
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
	afkAutoplay: flag,
	afkServerOffer: flag,
	amplifier: flag,
	autoConvert: flag,
	autoHatchEggs: flag,
	autoOpenChests: flag,
	autoSeed: flag,
	bodySize: z.number().int().min(0).max(4),
	botChat: flag,
	buildingHats: flag,
	bunnyHop: flag,
	campaignNotifications: flag,
	challengeNotifications: flag,
	chatBubbles: flag,
	chatPrefix: z.string().max(32),
	connectNotifications: flag,
	contractSummary: flag,
	dropGems: small,
	dropLucky: small,
	dropXp: small,
	engineerPads: flag,
	entranceThemes: flag,
	footprints: z.number().int().min(0).max(18),
	fov: z.number().int().min(0).max(130),
	globalChat: flag,
	glow: flag,
	gravestones: flag,
	handSize: z.number().int().min(0).max(4),
	headSize: z.number().int().min(0).max(4),
	hideChat: flag,
	hideEffects: flag,
	hideSprays: flag,
	installed: flag,
	itemNotifications: flag,
	jobProgress: flag,
	jobStats: flag,
	killstreakAmount: z.number().int().min(0).max(100),
	killstreakEffect: z.number().int().min(0).max(7),
	killstreakSheen: z.number().int().min(0).max(7),
	levelHud: small,
	levelHudAnimation: small,
	levelHudPercent: flag,
	levelHudTitle: flag,
	levelHudX: z.number().int().min(0).max(100),
	levelHudY: z.number().int().min(0).max(100),
	levelTiers: small,
	levelUpNotifications: small,
	levelUpSounds: flag,
	loadoutPreset: z.number().int().min(0).max(LOADOUT_PRESET_MAX),
	lootSounds: flag,
	lowPerformance: flag,
	maHints: flag,
	/** A free mention sound: its place in `FREE_MENTION_SOUNDS` (#2013). */
	mentionSound: z.number().int().min(0).max(9),
	mentionSoundVolume: z.number().int().min(10).max(100),
	mentionSounds: flag,
	merchantVoices: flag,
	missionProgress: flag,
	missionStats: flag,
	missions: flag,
	music: flag,
	mute: flag,
	mvmAutoUpgrade: flag,
	mvmTimer: flag,
	mvmTimerClock: z.number().int().min(0).max(2),
	mvmTimes: flag,
	mvmTimesPr: flag,
	mvmTimesStars: flag,
	mvmTimesWr: flag,
	mvmUpgradeOrder: z.string().max(480),
	/** A bit per class and weapon slot (titan-robotweapons/own-rules.sp OWN_ALL). */
	ownWeapons: z.number().int().min(0).max(134_217_727),
	panelInterval: small,
	panelMode: small,
	petDye: z.number().int().min(0).max(12),
	petName: z.string().max(32),
	petSkin: z.number().int().min(0).max(49),
	petType: z.number().int().min(0).max(256),
	pyroVision: flag,
	questNotifications: flag,
	radioVolume: z.number().int().min(10).max(100),
	reanimators: small,
	reloadConsumable: flag,
	respawnEffectUntilDeath: flag,
	roundEndMusic: flag,
	roundEndMusicTold: flag,
	roundNotifications: flag,
	roundStartMusic: flag,
	saySounds: flag,
	saySoundsChat: flag,
	seasonalMusic: flag,
	shortChatPrefix: flag,
	sidePanel: small,
	skinWeapons: flag,
	snow: flag,
	spectators: small,
	sprayRulesSeen: flag,
	strangeHud: flag,
	supplyFaucets: flag,
	tankNotifications: flag,
	targetHud: flag,
	targetHudColor: z.string().max(16),
	targetHudSpawn: flag,
	thirdPerson: flag,
	tips: flag,
	torsoSize: z.number().int().min(0).max(4),
	tradeAds: flag,
	tradeChat: flag,
	trailGun: flag,
	unreadNotifications: flag,
	voiceChat: flag,
	voicePitch: z.number().int().min(1).max(255),
	volume: z.number().int().min(0).max(100),
	waveNotifications: flag,
	zombieSkin: flag,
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

/** Settings that are gone (#3311). */
const RETIRED_SETTINGS = new Set(["helpMenu", "logo"]);

/** A server with an older plugin may still send one beside others: those count. */
const dropRetired = (patch: unknown): unknown =>
	typeof patch === "object" && patch !== null && !Array.isArray(patch)
		? Object.fromEntries(
				Object.entries(patch).filter(([key]) => !RETIRED_SETTINGS.has(key))
			)
		: patch;

export const GameSettingsPatchSchema = z.preprocess(
	dropRetired,
	z
		.object(PATCH_SHAPE)
		.strict()
		.refine((p) => Object.keys(p).length > 0, "Empty patch")
);

/* --------------------------------- events ---------------------------------- */

export const SessionStartPayload = z.object({
	country: optionalText(3),
	ip: z
		.string()
		.max(64)
		.regex(/^[0-9a-fA-F.:]*$/, "Invalid ip")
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
		"The connection ended (disconnect, map-change timeout, plugin reload). Closes the presence and writes `ServerDisconnect`. `entered` is false when the player left while loading, and `loadSeconds` is the time from connecting to being in the game (#2091); both are left out when the server cannot tell.",
	domain: "foundation",
	emitters: ["titan-api"],
	payload: z.object({
		entered: z.boolean().optional(),
		loadSeconds: z.number().int().min(0).max(86_400).optional(),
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
		"Patch of in-game settings (only changed keys). Last-write-wins per key against `Profile.gameSettingsUpdatedAt`, so a replay never overwrites a newer website edit. `at` is when the player made the choice, for one carried over from a game server's own storage (#1494): it counts instead of the event's time and is never later.",
	domain: "foundation",
	emitters: ["titan-players", "titan-chat", "titan-api", "titan-cosmetics"],
	limits: { perPlayerPerMinute: 60 },
	payload: z.object({
		at: UnixSeconds.optional(),
		patch: GameSettingsPatchSchema,
	}),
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

/**
 * Notice of a revs answer: a `counters.delta` answered `BUDGET_HELD` has its
 * final result now (`eventId` is that event). It comes after the notices the
 * event itself raised. titan-api keeps the points pending until then and
 * passes the result on as TitanAPI_OnEventResult (#1945).
 */
export const COUNTERS_SETTLED_NOTICE = "counters.settled";
export interface CountersSettled {
	/** Why nothing was applied; "" when it was. */
	code: string;
	status: "applied" | "rejected";
}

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

const CHAT_ICON_COLOR_RE = /^[0-9A-F]{6}$/;

/** One part of a chat icon: an RRGGBB colour and the glyph drawn in it (★ ☆ ✦ ✧). */
export const ChatIconPartSchema = z.object({
	color: z.string().regex(CHAT_ICON_COLOR_RE),
	glyph: z.string().min(1).max(2),
});

export const ProfileSectionSchema = z.object({
	/**
	 * Admin XP badge (#1164) of a current staff member with admin XP: `rank`
	 * is the rank key (recruit, warden, sentinel, marshal, overseer, paragon),
	 * `rankName` its display name and `level` the admin level. Every player
	 * sees the rank next to the name; only staff viewers are shown the level
	 * (the plugin decides per viewer). `rank` "" and `level` 0 = no badge,
	 * also when the player hides their admin level or is undercover (#1242).
	 */
	adminBadge: z.object({
		level: z.number().int().min(0),
		rank: z.string(),
		rankName: z.string(),
	}),
	/** True while it is the player's birthday in their own time zone (chat badge). */
	birthday: z.boolean(),
	/**
	 * Seconds the player had already played on other Titan servers, or before a
	 * short drop, when they joined this one (#319); absent without any. The XP
	 * supercharge counts them on top of the connection time, and so do the
	 * plugins that show it.
	 */
	carriedSeconds: z.number().int().min(0).optional(),
	/**
	 * The role icons before the name in chat (#1241, #1342), drawn part by
	 * part as `\x07<color><glyph>`, the site's role marks
	 * (@hype/contracts/role-marks): `staff` the star of a staff member (Admin
	 * purple, Mod green), `plus` the pink heart of Titan+ (empty for staff, who
	 * wear their star, as on the site), `contributor` the teal diamond of a
	 * Contributor. Never a level (#1308). Empty = no icon; undercover staff
	 * send no staff or contributor icon and no `adminBadge`, and Role Icons off
	 * (`hideRoleIcons`) sends none at all. Titles never show in chat, only over
	 * the head.
	 */
	chatIcons: z.object({
		contributor: z.array(ChatIconPartSchema).max(3),
		plus: z.array(ChatIconPartSchema).max(3),
		staff: z.array(ChatIconPartSchema).max(3),
	}),
	/**
	 * True when the profile shows a Contributor badge (a merged contribution to
	 * titantf), whatever the player hides: the Contributor chat prefix (#814,
	 * #1342) is the player's own choice.
	 */
	contributor: z.boolean(),
	country: z.string(),
	/** Profile status text (legacy `description`). */
	description: z.string(),
	joinedAt: UnixSeconds.nullable(),
	/** The level to show: since the last rebirth, so it starts over at one. */
	level: z.number().int().min(1),
	/** 0..1 progress inside `level`. */
	levelProgress: z.number().min(0).max(1),
	name: z.string(),
	plus: z.object({ active: z.boolean(), expiresAt: UnixSeconds.nullable() }),
	/**
	 * Rebirth: the player started their level over for a permanent career XP
	 * boost. `count` is the R mark next to the level (0 = none, draw no mark),
	 * `boost` the career XP multiplier (the API applies it, 1 = none),
	 * `boostPct` the same in percent (150 = 1.5x, 100 = none), `lifetimeLevel`
	 * the level of all XP ever earned, `nextLevel` the shown level the next
	 * rebirth needs and `spentXp` the part of `score` that no longer counts for
	 * `level`: XP inside the shown level is worked out from `score - spentXp`.
	 * All of them are hot paths (`profile.rebirth.*`).
	 */
	rebirth: z.object({
		boost: z.number().min(1),
		boostPct: z.number().int().min(100),
		count: z.number().int().min(0),
		lifetimeLevel: z.number().int().min(1),
		nextLevel: z.number().int().min(1),
		spentXp: z.number().int().min(0),
	}),
	/** Lifetime XP. A rebirth never lowers it. */
	score: z.number(),
	/**
	 * True when the plugin may show this player ads (#953): false with an active
	 * Titan+ and for players under 18. It never says which of the two.
	 */
	showAds: z.boolean(),
	siteRole: z.string(),
	steamId: SteamId64,
	/**
	 * The title the player wears (Loadout > Title): it floats over their head
	 * and never shows in chat (#945, #1241). `name` is "" without one,
	 * `color` is the tag's RRGGBB, `xpBoostPct` the holder's XP bonus in
	 * percent on top of every other boost (0 = none). `gradient` is the
	 * title's gradient (#1343, contracts/title-gradient.ts), "<sweep|pulse>
	 * <seconds> <RRGGBB>..." with every stop lifted to read on black, "" or
	 * absent for a solid title. `unusual` is the effect of an Unusual title
	 * (#1449), "<hat|taunt|weapon> <particle system>", absent without one.
	 * The styles of the worn copy (#1678) are already in it: `name` ends with
	 * the level it shows ("Architect Lv 5"), and `still` is only there, always
	 * true, when the owner stopped the title's colours: `gradient` is absent
	 * then.
	 * `size` is the size of a resized title (#1676) in percent of the normal
	 * one, absent at 100; it scales the title on top of the player's size.
	 */
	title: z.object({
		color: z.string(),
		gradient: z.string().optional(),
		name: z.string(),
		size: z.number().int().min(75).max(150).optional(),
		still: z.literal(true).optional(),
		unusual: z.string().optional(),
		xpBoostPct: z.number().int().min(0),
	}),
	userId: ObjectIdString,
	/** The titan.tf handle ("" when the player has none): in-game @mentions find a player by it. */
	username: z.string(),
	/**
	 * The welcome boost running now (#1716), absent without one: extra XP for a
	 * new player, or one back after a long break. `pct` is already in every
	 * award; the plugins show it until `until`.
	 */
	welcomeBoost: z
		.object({
			/** Extra credits for playing in percent, already in every reward (#1716). */
			creditPct: z.number().int().min(0).optional(),
			kind: z.enum(["new", "returning"]),
			pct: z.number().int().min(0),
			until: UnixSeconds,
		})
		.optional(),
	/**
	 * The player's own time zone (#960), from their titan.tf settings. Times
	 * stay unix seconds; a plugin shows one to this player as
	 * `time + offsetSeconds` labelled `label` (`!today`, `!inbox`, jobs,
	 * events). `name` is the IANA zone ("Asia/Singapore"), `label` its short
	 * name now ("SGT", "EDT", else "UTC+5:45"), `offsetSeconds` its offset
	 * from UTC when the section loaded (a clock change shows on the next
	 * load), `set` false when the player never picked one: then it is UTC.
	 */
	zone: z.object({
		label: z.string(),
		name: z.string(),
		offsetSeconds: z.number().int().min(-43_200).max(50_400),
		set: z.boolean(),
	}),
});
export type ProfileSection = z.infer<typeof ProfileSectionSchema>;

export const profileSection = defineSection({
	description:
		"Identity, lifetime XP score, the level to show and the rebirth mark, site role, Titan+ status, whether today is the player's birthday, the title they wear (shown over the head), the admin XP badge of a staff member, the staff and contributor icons before their name in chat and their own time zone.",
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

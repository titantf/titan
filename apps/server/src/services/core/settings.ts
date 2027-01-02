import { DomainError } from "@hype/contracts/errors";
import { LANGUAGE_CODES } from "@hype/contracts/languages";
import { FREE_MENTION_SOUNDS } from "@hype/contracts/mention-sounds";
import { ProfileModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { z } from "zod";
import { hasPlus } from "./badges";
import { CASE_INSENSITIVE } from "./text-search";

/* --------------------------------- general -------------------------------- */

/** Legacy: ctype_alnum, unique. Empty clears the username. */
export const usernameSchema = z
	.string()
	.trim()
	.max(32)
	.regex(/^[a-z0-9]*$/i, "Letters and numbers only");

/** What a profile's address already means: a player's ids, and yourself. */
const RESERVED_ADDRESS = /^(?:\d+|[0-9a-f]{24}|me)$/i;

/**
 * True for a custom address that a profile link reads as an id first
 * (resolveProfile): it would open another player's profile, or none (#4348).
 */
export const isReservedAddress = (address: string): boolean =>
	RESERVED_ADDRESS.test(address);

let timezones: Set<string> | null = null;
export function isTimezone(value: string): boolean {
	if (!timezones) {
		timezones = new Set(Intl.supportedValuesOf("timeZone"));
		timezones.add("UTC");
	}
	return timezones.has(value) || isZoneAlias(value);
}

const ZONE_NAME = /^[A-Za-z_]+(?:\/[\w+-]+)+$/;

/** Another name of a zone: some browsers say "Asia/Kolkata", others "Asia/Calcutta". */
function isZoneAlias(value: string): boolean {
	if (!ZONE_NAME.test(value)) {
		return false;
	}
	try {
		return Boolean(new Intl.DateTimeFormat("en-US", { timeZone: value }));
	} catch {
		return false;
	}
}

const zoneSchema = z
	.string()
	.max(64)
	.refine((v) => v === "" || isTimezone(v), "Unknown timezone");

export const generalSettingsSchema = z
	.object({
		bio: z.string().max(5000),
		contactEmail: z.union([z.literal(""), z.email().max(254)]),
		/** The browser's zone, saved only while the account is on Auto (#1476). */
		detectedTimezone: zoneSchema,
		/** Language of the site (#223); empty follows the browser. */
		language: z.union([z.literal(""), z.enum(LANGUAGE_CODES)]),
		statusText: z.string().max(140),
		timezone: zoneSchema,
		/** Picked by hand (true) or Auto (false). */
		timezoneFixed: z.boolean(),
		username: usernameSchema,
	})
	.partial();

/* ------------------------------ customization ----------------------------- */

export const COLOR_NAMES = [
	"blue",
	"brown",
	"cyan",
	"green",
	"grey",
	"indigo",
	"orange",
	"pink",
	"purple",
	"red",
	"teal",
	"yellow",
] as const;

/** 0 Default, 1 Dark, 2 Light, 3 Lights Out, 4 Classic Titan, 5 Navy. */
export const STYLE_VALUES = [0, 1, 2, 3, 4, 5] as const;

export const customizationSettingsSchema = z
	.object({
		dark: z.union(STYLE_VALUES.map((v) => z.literal(v))),
		darkSidebar: z.boolean(),
		fullWidth: z.boolean(),
		intensity: z.number().int().min(100).max(800).multipleOf(100),
		inverseNavbar: z.boolean(),
		navbar: z.enum(COLOR_NAMES),
		theme: z.enum(COLOR_NAMES),
	})
	.partial();

/* ---------------------------------- game ---------------------------------- */

const zeroTo = (max: number) => z.number().int().min(0).max(max);

/**
 * `PATCH /api/core/settings/game`, by stored names. What the values mean and
 * who may use them is `@hype/contracts/player-settings` (`levelTiers` is its
 * `chatPrefix`).
 */
export const gameSettingsSchema = z
	.object({
		// Items (legacy bug saved presets C–H as B; all 8 presets work now)
		autoConvert: z.boolean(),
		// Chat
		botChat: z.boolean(),
		// Show other players' chat bubbles above their heads (Chat Bubble items)
		chatBubbles: z.boolean(),
		// Bunny hopping on servers that have it (!bhop)
		bunnyHop: z.boolean(),
		// Hats on the player's buildings (#1494)
		buildingHats: z.boolean(),
		// A bot plays for an AFK player (#1417)
		afkAutoplay: z.boolean(),
		// A busier server is offered to an AFK player (#181)
		afkServerOffer: z.boolean(),
		// AFK players move to a server that needs players (#1691)
		autoSeed: z.boolean(),
		// New chests and Pet Eggs open by themselves (#2281)
		autoHatchEggs: z.boolean(),
		autoOpenChests: z.boolean(),
		// Teammates' voice commands in chat
		voiceChat: z.boolean(),
		// Center panel
		challengeNotifications: z.boolean(),
		// Notifications
		campaignNotifications: z.boolean(),
		connectNotifications: z.boolean(),
		contractSummary: z.boolean(),
		dropGems: zeroTo(3),
		dropLucky: zeroTo(3),
		dropXp: zeroTo(3),
		// Hears the themes of players who join (#303)
		entranceThemes: z.boolean(),
		// Footprints, by the number of the shared list (#1494)
		footprints: zeroTo(18),
		// Rainbow outline and the Titan+ sizes; 0 is the normal size (#1376)
		glow: z.boolean(),
		bodySize: zeroTo(4),
		handSize: zeroTo(4),
		headSize: zeroTo(4),
		torsoSize: zeroTo(4),
		// Field of view on every server; 0 = the game's own, under 20 counts as 0
		fov: z.number().int().min(0).max(130),
		globalChat: z.boolean(),
		// Players' gravestones and their messages (#255)
		gravestones: z.boolean(),
		// General
		hideChat: z.boolean(),
		hideEffects: z.boolean(),
		hideSprays: z.boolean(),
		itemNotifications: z.boolean(),
		jobProgress: z.boolean(),
		// Right panel
		jobStats: z.boolean(),
		// Killstreak on spawn, killstreaker and sheen; 0 is off (#416)
		killstreakAmount: zeroTo(100),
		killstreakEffect: zeroTo(7),
		killstreakSheen: zeroTo(7),
		// HUD
		levelHud: zeroTo(5),
		levelHudAnimation: zeroTo(3),
		levelHudPercent: z.boolean(),
		levelHudTitle: z.boolean(),
		// Where the level HUD starts, percent of the screen (#120).
		levelHudX: zeroTo(100),
		levelHudY: zeroTo(100),
		levelTiers: z.number().int().min(-1).max(25),
		levelUpNotifications: zeroTo(3),
		levelUpSounds: z.boolean(),
		loadoutPreset: zeroTo(7),
		logo: z.boolean(),
		lootSounds: z.boolean(),
		// Heavy effects hidden on the game servers (#1646)
		lowPerformance: z.boolean(),
		// Heard when somebody mentions the player: on or off, volume, free sound (#2013)
		mentionSounds: z.boolean(),
		mentionSoundVolume: z.number().int().min(10).max(100).multipleOf(10),
		mentionSound: zeroTo(FREE_MENTION_SOUNDS.length - 1),
		// Hears the merchants on the map (#6847)
		merchantVoices: z.boolean(),
		missionProgress: z.boolean(),
		missionStats: z.boolean(),
		missions: z.boolean(),
		// Music Titan plays and !radio, on unless the player turns it off (#218)
		music: z.boolean(),
		// Sounds: `mute` = custom item sounds off; volume in percent (legacy 0.0–1.0)
		mute: z.boolean(),
		// MvM auto-upgrade in upgrade stations, on unless the player turns it off (#817, #1327)
		mvmAutoUpgrade: z.boolean(),
		// MvM run timer and best times on the screen (#1653); clock: 0 wave and run, 1 wave, 2 run
		mvmTimer: z.boolean(),
		mvmTimerClock: zeroTo(2),
		mvmTimes: z.boolean(),
		mvmTimesPr: z.boolean(),
		mvmTimesStars: z.boolean(),
		mvmTimesWr: z.boolean(),
		mvmUpgradeOrder: z.string().max(480),
		// Side panel (#1413): seconds per page; 0 rotates, 1 shows all at once
		panelInterval: z.number().int().min(5).max(30),
		panelMode: zeroTo(1),
		// Battles for the pet stadium of the map, and reminders of it (#6994)
		petMessages: z.boolean(),
		pyroVision: z.boolean(),
		questNotifications: z.boolean(),
		// `!radio` music volume in percent; never 0 (Stop does that)
		radioVolume: z.number().int().min(10).max(100).multipleOf(10),
		reanimators: zeroTo(2),
		reloadConsumable: z.boolean(),
		// Respawn effect stays until death instead of 7 seconds (#331)
		respawnEffectUntilDeath: z.boolean(),
		// Hears the music of other players when a round ends (#5068)
		roundEndMusic: z.boolean(),
		roundNotifications: z.boolean(),
		// Hears the music of a random player when a round starts (#305)
		roundStartMusic: z.boolean(),
		// Say sounds heard, and their messages in chat (#1494)
		saySounds: z.boolean(),
		saySoundsChat: z.boolean(),
		// TF2's own holiday music in spawn rooms (#162)
		seasonalMusic: z.boolean(),
		shortChatPrefix: z.boolean(),
		// Side panel lines: the tracked list, 0 = own order, 1 = closest to complete first (#1419)
		sidePanel: zeroTo(1),
		skinWeapons: z.boolean(),
		snow: z.boolean(),
		spectators: zeroTo(2),
		// Rank and kills of the strange weapon in hand, on the Idle server (#1754)
		strangeHud: z.boolean(),
		supplyFaucets: z.boolean(),
		tankNotifications: z.boolean(),
		targetHud: z.boolean(),
		targetHudSpawn: z.boolean(),
		thirdPerson: z.boolean(),
		tips: z.boolean(),
		// Trade ads in chat: seen, and one's own posted with Titan+ (#1372)
		tradeAds: z.boolean(),
		unreadNotifications: z.boolean(),
		volume: z.number().int().min(0).max(100).multipleOf(10),
		waveNotifications: z.boolean(),
		// Choices the servers' own plugins kept before (#1828); the pitch in percent
		amplifier: z.boolean(),
		engineerPads: z.boolean(),
		maHints: z.boolean(),
		tradeChat: z.boolean(),
		trailGun: z.boolean(),
		voicePitch: z.number().int().min(1).max(255),
		zombieSkin: z.boolean(),
	})
	.partial();

/* -------------------------------- privacy --------------------------------- */

/** Anchored version of the legacy (unanchored) Steam trade-offer URL regex. */
export const STEAM_TRADE_URL_RE =
	/^https:\/\/steamcommunity\.com\/tradeoffer\/new\/\?partner=\d{1,12}&token=[a-zA-Z0-9_-]{1,16}$/;

export const privacySettingsSchema = z
	.object({
		privateInventory: z.boolean(),
		privateProfile: z.boolean(),
		tradeUrl: z.union([
			z.literal(""),
			z
				.string()
				.trim()
				.regex(STEAM_TRADE_URL_RE, "Invalid Steam trade offer URL"),
		]),
	})
	.partial();

/* ------------------------------- Titan Plus ------------------------------- */

const hexColor = z.union([
	z.literal(""),
	z
		.string()
		.regex(/^#?[0-9a-f]{6}$/i, "Use a hex colour")
		.transform((v) => v.replace("#", "").toUpperCase()),
]);

/** The target HUD colour may add an opacity: RRGGBBAA (RRGGBB is opaque). */
const hexColorAlpha = z.union([
	z.literal(""),
	z
		.string()
		.regex(/^#?[0-9a-f]{6}([0-9a-f]{2})?$/i, "Use a hex colour")
		.transform((v) => v.replace("#", "").toUpperCase()),
]);

export const plusSettingsSchema = z
	.object({
		background: z.union([
			z.literal(""),
			z.url({ protocol: /^https$/ }).max(512),
		]),
		customTitle: z.string().trim().max(32),
		customTitleColor: hexColor,
		customUrl: z
			.string()
			.trim()
			.max(32)
			.regex(/^[a-z0-9]*$/i, "Letters and numbers only"),
		nameColor: hexColor,
		targetHudColor: hexColorAlpha,
		trailColor: hexColor,
		trailType: zeroTo(3),
	})
	.partial();

/**
 * Titan+ on the account surfaces (/me, settings, home): staff count as Plus
 * (legacy flags b/o/z implied `r`). Rule table: services/core/badges.ts.
 */
export function isPlus(
	profile: { plusUntil?: Date | null } | null,
	role: string | null | undefined,
	now: Date | number = Date.now()
): boolean {
	return hasPlus(profile?.plusUntil, role, { now, staffImpliesPlus: true });
}

/** Titan trade URL secret: 8 alphanumerics from a CSPRNG (legacy used mt_rand). */
const ALNUM = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
export function generateSecretKey(length = 8): string {
	const out: string[] = [];
	const bytes = new Uint8Array(length * 2);
	while (out.length < length) {
		crypto.getRandomValues(bytes);
		for (const b of bytes) {
			// 248 = 62 * 4 → unbiased
			if (b < 248 && out.length < length) {
				out.push(ALNUM[b % 62] as string);
			}
		}
	}
	return out.join("");
}

/**
 * True for a new username that is another player's custom URL, or the other way
 * round. A name opens one profile, by either of the two (resolveProfile), and
 * each unique index sees only its own field. A name saved before stays.
 */
async function isOthersHandle(
	profileId: unknown,
	field: "customUrl" | "username",
	value: unknown
): Promise<boolean> {
	if (typeof value !== "string" || !value) {
		return false;
	}
	const isName = field === "username";
	const own = isName ? { username: value } : { customUrl: value };
	const other = isName ? { customUrl: value } : { username: value };
	const [theirs, saved] = await Promise.all([
		ProfileModel.exists({ _id: { $ne: profileId }, ...other }).collation(
			CASE_INSENSITIVE
		),
		ProfileModel.exists({ _id: profileId, ...own }).collation(CASE_INSENSITIVE),
	]);
	return Boolean(theirs && !saved);
}

/**
 * Apply a profile update guarded by a unique index (username, custom URL): a
 * duplicate is `409 <takenCode>` (stable code per field, never a generic
 * CONFLICT). So is a name that another player has as the other of the two.
 */
export async function updateProfileUnique(
	profileId: unknown,
	update: { $set: Record<string, unknown>; $unset?: Record<string, unknown> },
	taken: { code: "USERNAME_TAKEN" | "CUSTOM_URL_TAKEN"; message: string }
): Promise<void> {
	const field = taken.code === "USERNAME_TAKEN" ? "username" : "customUrl";
	if (await isOthersHandle(profileId, field, update.$set[field])) {
		throw new DomainError(409, taken.code, taken.message);
	}
	try {
		await ProfileModel.updateOne(
			{ _id: profileId },
			{
				$set: update.$set,
				...(update.$unset && Object.keys(update.$unset).length
					? { $unset: update.$unset }
					: {}),
			}
		);
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			// biome-ignore lint/style/useErrorCause: `cause` is the 5th constructor argument
			throw new DomainError(409, taken.code, taken.message, undefined, {
				cause: error,
			});
		}
		throw error;
	}
}

import { hasRole } from "@hype/auth";
import { DomainError } from "@hype/contracts/errors";
import { ProfileModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { z } from "zod";
import { hasPlus } from "./badges";

/* --------------------------------- general -------------------------------- */

/** Legacy: ctype_alnum, unique. Empty clears the username. */
export const usernameSchema = z
	.string()
	.trim()
	.max(32)
	.regex(/^[a-z0-9]*$/i, "Letters and numbers only");

let timezones: Set<string> | null = null;
export function isTimezone(value: string): boolean {
	if (!timezones) {
		timezones = new Set(Intl.supportedValuesOf("timeZone"));
		timezones.add("UTC");
	}
	return timezones.has(value);
}

export const generalSettingsSchema = z
	.object({
		bio: z.string().max(5000),
		contactEmail: z.union([z.literal(""), z.email().max(254)]),
		statusText: z.string().max(140),
		timezone: z
			.string()
			.max(64)
			.refine((v) => v === "" || isTimezone(v), "Unknown timezone"),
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

/** 0 Default, 1 Dark, 2 Light, 3 Lights Out, 4 Classic Titan. */
export const STYLE_VALUES = [0, 1, 2, 3, 4] as const;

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
 * Chat prefix (leveltiers) values: -1 None, 0 Random, 1 Level Tier, 2 Level,
 * 3 XP, 4 Rank, 5 National Rank, 6 Credits, 7 Gems, 8 Kills, 9 Assists,
 * 10 Deaths, 11 Rounds Won, 12 KDR, 13 Robot Kills, 14 Robot Assists,
 * 15 Robot Deaths, 16 Robot KDR, 17 2-letter country, 18 3-letter country,
 * 19 YouTuber, 20 Twitch Streamer, 21 Titan+, 22 Staff, 23 Mod, 24 Admin,
 * 25 Developer.
 */
export const CHAT_PREFIX_MIN = -1;
export const CHAT_PREFIX_MAX = 25;

/** Legacy accepted any value here (privilege-looking prefixes for everyone). Gate them. */
export function canUseChatPrefix(
	value: number,
	ctx: { plus: boolean; role: string | null | undefined }
): boolean {
	switch (value) {
		case 21:
			return ctx.plus;
		case 22:
		case 23:
			return hasRole(ctx.role, "mod");
		case 24:
			return hasRole(ctx.role, "admin");
		case 25:
			return hasRole(ctx.role, "root");
		default:
			return value >= CHAT_PREFIX_MIN && value <= CHAT_PREFIX_MAX;
	}
}

export const gameSettingsSchema = z
	.object({
		// Items (legacy bug saved presets C–H as B; all 8 presets work now)
		autoConvert: z.boolean(),
		// Chat
		botChat: z.boolean(),
		// Show other players' chat bubbles above their heads (Chat Bubble items)
		chatBubbles: z.boolean(),
		// Center panel
		challengeNotifications: z.boolean(),
		// Notifications
		connectNotifications: z.boolean(),
		dropGems: zeroTo(3),
		dropLucky: zeroTo(3),
		dropXp: zeroTo(3),
		globalChat: z.boolean(),
		// General
		helpMenu: z.boolean(),
		hideChat: z.boolean(),
		hideEffects: z.boolean(),
		itemNotifications: z.boolean(),
		jobProgress: z.boolean(),
		// Right panel
		jobStats: z.boolean(),
		// HUD
		levelHud: zeroTo(5),
		levelHudAnimation: zeroTo(3),
		levelHudPercent: z.boolean(),
		levelTiers: z.number().int().min(CHAT_PREFIX_MIN).max(CHAT_PREFIX_MAX),
		levelUpNotifications: zeroTo(3),
		loadoutPreset: zeroTo(7),
		logo: z.boolean(),
		missionProgress: z.boolean(),
		missionStats: z.boolean(),
		missions: z.boolean(),
		// Sounds: `mute` = custom item sounds off; volume in percent (legacy 0.0–1.0)
		mute: z.boolean(),
		pyroVision: z.boolean(),
		questNotifications: z.boolean(),
		// `!radio` music volume in percent; never 0 (Stop does that)
		radioVolume: z.number().int().min(10).max(100).multipleOf(10),
		reanimators: zeroTo(2),
		reloadConsumable: z.boolean(),
		roundNotifications: z.boolean(),
		shortChatPrefix: z.boolean(),
		snow: z.boolean(),
		spectators: zeroTo(2),
		supplyFaucets: z.boolean(),
		syncNotifications: z.boolean(),
		tankNotifications: z.boolean(),
		targetHud: z.boolean(),
		targetHudSpawn: z.boolean(),
		thirdPerson: z.boolean(),
		tips: z.boolean(),
		unreadNotifications: z.boolean(),
		volume: z.number().int().min(0).max(100).multipleOf(10),
		waveNotifications: z.boolean(),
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
		targetHudColor: hexColor,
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
 * Apply a profile update guarded by a unique index (username, custom URL): a
 * duplicate is `409 <takenCode>` (stable code per field, never a generic
 * CONFLICT).
 */
export async function updateProfileUnique(
	profileId: unknown,
	update: { $set: Record<string, unknown>; $unset?: Record<string, unknown> },
	taken: { code: "USERNAME_TAKEN" | "CUSTOM_URL_TAKEN"; message: string }
): Promise<void> {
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

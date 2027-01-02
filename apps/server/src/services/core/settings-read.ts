// How the settings pages read a stored profile: the profile itself, and its site
// and game settings with the defaults a missing value stands for.
import { DomainError } from "@hype/contracts/errors";
import { ProfileModel } from "@hype/db";

import { isFilledIn, sidePanelOf } from "./player-settings";

export async function loadSettings(userId: string) {
	const profile = await ProfileModel.findOne({ userId })
		.select("+secretKey")
		.lean();
	if (!profile) {
		throw new DomainError(404, "PROFILE_NOT_FOUND", "Profile not found");
	}
	return profile;
}

/**
 * Lean read of the site settings: a profile saved before "Full width" (9 Dec
 * 2026) has no such field and may still hold the dropped `boxed`, which is
 * left out so boxed players get the default width.
 */
export function customizationOf<T extends { fullWidth?: boolean }>(
	settings: T | null | undefined
) {
	const { boxed: _dropped, ...rest } = (settings ?? {}) as T & {
		boxed?: unknown;
	};
	return { ...rest, fullWidth: settings?.fullWidth ?? false };
}

/** The MvM run timer (#1653): only a choice is stored, so a missing value reads as the default. */
function runTimerOf(
	stored: Awaited<ReturnType<typeof loadSettings>>["gameSettings"]
) {
	return {
		mvmTimer: stored?.mvmTimer ?? true,
		mvmTimerClock: stored?.mvmTimerClock ?? 0,
		mvmTimes: stored?.mvmTimes ?? true,
		mvmTimesPr: stored?.mvmTimesPr ?? true,
		mvmTimesStars: stored?.mvmTimesStars ?? true,
		mvmTimesWr: stored?.mvmTimesWr ?? true,
	};
}

/** What happens while AFK: autoplay (#1417) and offers (#181) on, Auto seed off (#1691) until the player chooses. */
function afkOf(
	stored: Awaited<ReturnType<typeof loadSettings>>["gameSettings"]
) {
	return {
		afkAutoplay: stored?.afkAutoplay ?? true,
		afkServerOffer: stored?.afkServerOffer ?? true,
		autoSeed: stored?.autoSeed ?? false,
	};
}

/** The pet (#419): none, in its own colours, until the player chooses. */
function petOf(
	stored: Awaited<ReturnType<typeof loadSettings>>["gameSettings"]
) {
	return {
		petDye: stored?.petDye ?? 0,
		petName: stored?.petName ?? "",
		petSkin: stored?.petSkin ?? 0,
		petType: stored?.petType ?? 0,
	};
}

/** Sizes and glow (#1376): normal size and no glow until the player chooses. */
function sizesOf(
	stored: Awaited<ReturnType<typeof loadSettings>>["gameSettings"]
) {
	return {
		bodySize: stored?.bodySize ?? 0,
		glow: stored?.glow ?? false,
		handSize: stored?.handSize ?? 0,
		headSize: stored?.headSize ?? 0,
		torsoSize: stored?.torsoSize ?? 0,
	};
}

/** The choices the servers' own plugins kept before (#1828, #668): theirs until the player chooses. */
function serverChoicesOf(
	stored: Awaited<ReturnType<typeof loadSettings>>["gameSettings"]
) {
	return {
		amplifier: stored?.amplifier ?? false,
		engineerPads: stored?.engineerPads ?? false,
		maHints: stored?.maHints ?? true,
		ownWeapons: stored?.ownWeapons ?? 0,
		tradeChat: stored?.tradeChat ?? true,
		trailGun: stored?.trailGun ?? true,
		voicePitch: stored?.voicePitch ?? 100,
		zombieSkin: stored?.zombieSkin ?? false,
	};
}

/** What the player hears of the servers: all of it until they turn it off. */
function soundsOf(
	stored: Awaited<ReturnType<typeof loadSettings>>["gameSettings"]
) {
	return {
		entranceThemes: stored?.entranceThemes ?? true,
		mentionSound: stored?.mentionSound ?? 0,
		mentionSounds: stored?.mentionSounds ?? true,
		mentionSoundVolume: stored?.mentionSoundVolume ?? 100,
		merchantVoices: stored?.merchantVoices ?? true,
		music: stored?.music ?? true,
		roundEndMusic: stored?.roundEndMusic ?? true,
		roundStartMusic: stored?.roundStartMusic ?? true,
		saySounds: stored?.saySounds ?? true,
		saySoundsChat: stored?.saySoundsChat ?? true,
		seasonalMusic: stored?.seasonalMusic ?? true,
	};
}

/** The side panel turns its pages only for a player who chose that (#6868). */
function panelModeOf(profile: Awaited<ReturnType<typeof loadSettings>>) {
	return isFilledIn(profile, "panelMode")
		? 1
		: (profile.gameSettings?.panelMode ?? 1);
}

/**
 * The game settings as stored. MvM auto-upgrade has no database default: it is
 * on until the player turns it off (#1327), so a missing value reads as on.
 */
export function gameOf(profile: Awaited<ReturnType<typeof loadSettings>>) {
	const stored = profile.gameSettings;
	return {
		...stored,
		...runTimerOf(stored),
		...afkOf(stored),
		...sizesOf(stored),
		...soundsOf(stored),
		...petOf(stored),
		...serverChoicesOf(stored),
		mvmAutoUpgrade:
			isFilledIn(profile, "mvmAutoUpgrade") || stored?.mvmAutoUpgrade !== false,
		panelMode: panelModeOf(profile),
		sidePanel: sidePanelOf(profile),
		// Only a choice is stored for these, so a missing value reads as the
		// default: the choices of #1494 and #416, the
		// upgrade order (#1327), the contract summary (#347) and the level HUD's place (#120).
		autoHatchEggs: stored?.autoHatchEggs ?? false,
		autoOpenChests: stored?.autoOpenChests ?? false,
		buildingHats: stored?.buildingHats ?? true,
		campaignNotifications: stored?.campaignNotifications ?? true,
		contractSummary: stored?.contractSummary ?? true,
		footprints: stored?.footprints ?? 0,
		killstreakAmount: stored?.killstreakAmount ?? 0,
		killstreakEffect: stored?.killstreakEffect ?? 0,
		killstreakSheen: stored?.killstreakSheen ?? 0,
		levelHudX: stored?.levelHudX ?? 3,
		levelHudY: stored?.levelHudY ?? 3,
		lowPerformance: stored?.lowPerformance ?? false,
		mvmUpgradeOrder: stored?.mvmUpgradeOrder ?? "",
		petMessages: stored?.petMessages ?? true,
		roundEndMusicTold: stored?.roundEndMusicTold ?? false,
		skinWeapons: stored?.skinWeapons ?? true,
		sprayRulesSeen: stored?.sprayRulesSeen ?? false,
		strangeHud: stored?.strangeHud ?? true,
		tradeAds: stored?.tradeAds ?? true,
	};
}

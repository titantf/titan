import type { SettingSectionId } from "./player-setting-types";
import type { PlayerSettingKey } from "./player-settings";

/**
 * The day each player setting went live (UTC), by its section: `player-settings.ts`
 * has the setting, this has its date. The site shows "New" on a setting for 30 days
 * from it, to players who joined before that day (titan#2914).
 *
 * A new setting needs its date here, or `setting-dates.test.ts` fails. Nothing has
 * to be taken out by hand: an old date shows nothing. Kept apart from the settings
 * and without imports, because every page of the site loads it with the menu.
 */
export const SETTING_DATES = {
	badges: {
		"2026-12-21": [
			"hideRoleIcons",
			"hideContributorLevel",
			"hideAdminLevel",
			"undercover",
		],
	},
	center: { "2026-12-23": ["mvmTimer", "mvmTimerClock"] },
	chat: {
		"2026-12-17": ["voiceChat"],
		"2026-12-23": ["tradeAds"],
		"2026-12-24": ["tradeChat"],
	},
	feed: {
		"2026-12-23": [
			"feedRebirths",
			"feedLevels",
			"feedBattlepass",
			"feedAchievements",
			"feedTitles",
			"feedDrops",
			"feedGuildFounded",
			"feedGuildJoins",
			"feedGuildOwner",
			"feedCoinflips",
			"feedJackpots",
			"feedUnusuals",
			"feedWeapons",
			"feedSeasons",
			"feedContracts",
			"feedPacks",
			"feedFlair",
			"feedPurchases",
			"feedWeddings",
			"feedTrades",
			"feedThreads",
			"feedLoadouts",
			"feedWorkshop",
			"feedMissions",
			"feedPlaytime",
			"feedClimb",
			"feedCollection",
			"feedCommunity",
			"feedAdvent",
			"feedSanta",
			"feedCrafting",
			"feedCards",
			"feedBounties",
			"feedReputation",
			"feedScreenshots",
			"feedBirthday",
			"feedAnniversaries",
		],
		"2026-12-24": ["feedMedals"],
	},
	general: {
		"2026-12-19": ["hideSprays", "fov"],
		"2026-12-20": ["bunnyHop"],
		"2026-12-21": ["respawnEffectUntilDeath", "mvmAutoUpgrade"],
		"2026-12-22": ["gravestones", "mvmUpgradeOrder", "buildingHats"],
		"2026-12-23": ["lowPerformance", "afkServerOffer", "autoSeed"],
		"2026-12-24": ["afkAutoplay", "engineerPads", "amplifier", "maHints"],
	},
	hud: {
		"2026-12-19": ["levelHudTitle"],
		"2026-12-23": ["strangeHud"],
		"2026-12-24": ["levelHudX", "levelHudY"],
		"2027-01-02": ["logo"],
	},
	items: {
		"2026-12-22": [
			"footprints",
			"killstreakAmount",
			"killstreakSheen",
			"killstreakEffect",
		],
		"2026-12-23": ["skinWeapons"],
		"2026-12-24": [
			"glow",
			"bodySize",
			"headSize",
			"torsoSize",
			"handSize",
			"zombieSkin",
		],
		"2026-12-25": ["trailGun"],
		"2026-12-26": ["autoOpenChests", "autoHatchEggs"],
	},
	look: {
		"2026-12-19": ["walletLeather"],
		"2026-12-24": [
			"siteSnow",
			"siteMusic",
			"siteSounds",
			"othersFlair",
			"skipChestRoll",
		],
	},
	notifications: {
		"2026-12-24": ["contractSummary"],
		"2026-12-29": ["campaignNotifications"],
		"2027-01-02": ["petMessages"],
	},
	plus: {
		"2026-12-23": ["chatPrefixColor"],
		"2026-12-24": [
			"customTitleRed",
			"customTitleRedColor",
			"customTitleBlu",
			"customTitleBluColor",
			"joinMessage",
			"chatRainbowTag",
			"chatRainbowName",
			"chatRainbowMessage",
		],
		"2026-12-25": ["targetHudStatus"],
	},
	privacy: {
		"2026-12-24": [
			"friendsList",
			"privateMessages",
			"privateMessagesInGame",
			"readTicks",
		],
		"2026-12-27": ["privateContracts"],
		"2026-12-29": ["wishlist"],
	},
	right: {
		"2026-12-22": ["sidePanel", "panelMode", "panelInterval"],
		"2026-12-23": ["mvmTimes", "mvmTimesPr", "mvmTimesWr", "mvmTimesStars"],
	},
	sounds: {
		"2026-12-19": ["levelUpSounds", "lootSounds"],
		"2026-12-22": ["saySounds", "saySoundsChat"],
		"2026-12-23": ["seasonalMusic"],
		"2026-12-24": ["music", "entranceThemes", "roundStartMusic", "voicePitch"],
		"2026-12-25": ["mentionSounds", "mentionSoundVolume", "mentionSound"],
		"2026-12-29": ["roundEndMusic"],
		"2027-01-01": ["merchantVoices"],
	},
	trading: { "2026-12-23": ["tradeOffersTitan", "tradeOffersSteam"] },
} as const satisfies Partial<
	Record<SettingSectionId, Record<string, readonly PlayerSettingKey[]>>
>;

/** One setting's day: the section that shows it, its key and the date. */
export interface SettingDate {
	key: PlayerSettingKey;
	section: SettingSectionId;
	/** The day it went live, such as `2026-12-24`. */
	since: string;
}

/** `SETTING_DATES` as one list. */
export const settingDates = (): SettingDate[] =>
	Object.entries(SETTING_DATES).flatMap(([section, days]) =>
		Object.entries(days as Record<string, readonly PlayerSettingKey[]>).flatMap(
			([since, keys]) =>
				keys.map((key) => ({
					key,
					section: section as SettingSectionId,
					since,
				}))
		)
	);

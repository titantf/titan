/**
 * Every setting a player has on their titan.tf account, defined once (#668) for
 * the game servers, the website and the launcher: their settings pages and the
 * keys of `/api/core/player-settings`. Add a setting here first, then its stored
 * path in `apps/server/src/services/core/player-settings.ts`. Not here: favourite
 * servers, notifications, profile text, and what the launcher keeps for one PC.
 * Client code loads this file: import only import-free ones (zod-free.test.ts).
 */

import { FEED_SETTINGS } from "./feed-settings";
import {
	AFK_SETTINGS,
	CHAT_PREFIXES,
	colour,
	colourNames,
	FOOTPRINTS,
	flag,
	HUD_SETTINGS,
	KILLSTREAK_EFFECTS,
	KILLSTREAK_SHEENS,
	LEVEL_HUD_SETTINGS,
	type PlayerSetting,
	PRIVACY_SETTINGS,
	percent,
	pick,
	rows,
	type SettingSurface,
	SIZE_SETTINGS,
	TRADE_OFFER_SETTINGS,
} from "./player-setting-types";
import { PLUS_CHAT_SETTINGS } from "./plus-chat-settings";
import { SERVER_CHOICE_SETTINGS } from "./server-choice-settings";
import { SITE_CHOICE_SETTINGS } from "./site-choice-settings";
import { SOUND_SETTINGS } from "./sound-settings";

export {
	type ChatPrefixNeed,
	PLAYER_SETTING_SECTIONS,
	type PlayerSetting,
	type SettingAccess,
	type SettingOption,
	type SettingSectionId,
	type SettingSurface,
} from "./player-setting-types";

/* ---------------------------------- options --------------------------------- */

const DROPS = ["Off", "All", "Summary", "Total"];

/** The leathers of the site's wallet (#968), stored as 0 to 3. */
export const WALLET_LEATHERS = ["Onyx", "Saddle", "Oxblood", "Sage"];

/* ----------------------------------- list ----------------------------------- */

const GAME = ["game"] as const;
const SITE = ["site"] as const;
const LAUNCHER = ["launcher"] as const;

/** The list. Game keys are the names `TitanAPI_GetSetting` uses. */
export const PLAYER_SETTINGS = [
	...rows("general", GAME, [
		flag("lowPerformance", "Low Performance Mode", false, {
			description:
				"For a slow PC: hides pets, trails, backblings, snow, fireworks and the effects of robots and titles, for you only. The website has its own, in Customization.",
		}),
		flag("thirdPerson", "Third Person", false),
		flag("pyroVision", "Pyrovision", false),
		flag("hideEffects", "Particle Effects", false, {
			description: "Show custom particle effects.",
			inverted: true,
		}),
		flag("hideSprays", "Other Players' Sprays", false, {
			description: "Show sprays and spray items of other players.",
			inverted: true,
		}),
		flag("gravestones", "Gravestones", true, {
			description: "Show the gravestones of other players and their messages.",
		}),
		flag("snow", "Snow/Fog", true, {
			description:
				"Snow, rain, leaves and fog on the maps that have them, all year. In game: !snow.",
		}),
		{
			default: 0,
			description:
				"Your field of view on every server. 0 keeps your game's own, 20 to 130 sets it. In game: !fov <number>.",
			key: "fov" as const,
			label: "Field of View",
			max: 130,
			min: 0,
			step: 5,
			type: "integer" as const,
			unit: "" as const,
		},
		flag("bunnyHop", "Bunny Hop", true, {
			description:
				"Keep your speed when you jump again as you land, on servers with bunny hopping such as Deathrun. In game: !bhop.",
		}),
		flag("respawnEffectUntilDeath", "Respawn Effect Until Death", false, {
			description:
				"Keep your respawn effect on until you die. Off, it shows for 7 seconds after you spawn. Pick the effect in game with !re.",
		}),
		flag("mvmAutoUpgrade", "MvM Auto-Upgrade", true, {
			description:
				"Auto-upgrade spends your MvM cash on your class's upgrades for you, from the stock and the Machine Attacks upgrade lists. In game: !autoupgrade.",
			needsStamp: true,
		}),
		{
			default: "",
			description:
				"What auto-upgrade buys first for each class: weapons, body, canteen or single upgrades. In game: !upgradeorder.",
			key: "mvmUpgradeOrder" as const,
			label: "MvM Upgrade Order",
			maxLength: 480,
			shownWhen: { key: "mvmAutoUpgrade", value: true },
			type: "text" as const,
		},
		flag("buildingHats", "Building Hats", true, {
			description:
				"Your buildings wear your Mini Hats, or a random free hat, on the servers that have building hats. In game: !buildinghats.",
		}),
		...AFK_SETTINGS,
	]),
	...rows("hud", GAME, [
		flag("targetHud", "Target Hud", true),
		flag("targetHudSpawn", "Target Hud on Spawn", true, {
			description: "Shows your own hud 5 seconds after respawning.",
		}),
		pick("levelHud", "Level Hud", 1, [
			"Off",
			"Level XP Bar",
			"Level XP",
			"XP Bar",
			"XP",
			"Level",
		]),
		pick("levelHudAnimation", "Level Hud Animation", 1, [
			"Static",
			"Basic",
			"Inverse",
			"Matrix",
		]),
		...LEVEL_HUD_SETTINGS,
		flag("strangeHud", "Strange Weapon Hud", true, {
			description:
				"On the Idle server, shows the rank, the kills and the next rank of the strange weapon you hold. In game: !strangehud.",
		}),
		flag("logo", "titan.tf logo", true, {
			description:
				"Shows titan.tf at the bottom left of your screen for 5 seconds after you spawn.",
		}),
	]),
	...rows("center", GAME, [
		pick("dropXp", "XP", 1, DROPS),
		pick("dropGems", "Gems", 1, DROPS),
		pick("dropLucky", "Lucky Coins", 1, DROPS),
		flag("questNotifications", "Contract Progress", true),
		flag("challengeNotifications", "Campaign Contract Progress", true),
		flag("missionProgress", "Team Contract Progress", true),
		flag("jobProgress", "ConTracker Progress", true),
		flag("mvmTimer", "Run Timer", true, {
			description:
				"Shows the time of your run in the middle of the screen: the wave and the run in MvM, the course on Deathrun maps. In MvM only won waves count for the run.",
		}),
		pick("mvmTimerClock", "Run Timer Shows", 0, ["Both", "Wave", "Run"], {
			description: "In MvM: the wave's time, the whole run's, or both.",
			shownWhen: { key: "mvmTimer", value: true },
		}),
	]),
	...rows("right", GAME, [
		pick("sidePanel", "Side Panel", 1, ["Manual", "Auto"], {
			description:
				"Both show only what you track. Auto puts the closest to complete first, Manual keeps your order.",
		}),
		// Rotate was the default until #6868: only a player who chose it keeps it.
		pick("panelMode", "Side Panel Pages", 1, ["Rotate", "Show All at Once"], {
			description:
				"When contracts and tracked items don't all fit: one page at a time, or as many as fit.",
			needsStamp: true,
			shownWhen: { key: "sidePanel", value: 0 },
		}),
		{
			default: 8,
			key: "panelInterval" as const,
			label: "Rotate Every",
			options: [5, 8, 10, 15, 30].map((value) => ({
				label: `${value} seconds`,
				value,
			})),
			shownWhen: { key: "panelMode", value: 0 },
			type: "choice" as const,
		},
		pick("spectators", "Spectators", 1, ["Off", "List", "Count"]),
		flag("supplyFaucets", "Supply Faucets", true),
		pick("reanimators", "Reanimators", 1, ["Off", "Count", "List"]),
		flag("missionStats", "Team Contract Progress", true),
		flag("jobStats", "ConTracker Progress", true),
		flag("mvmTimes", "Run Times", true, {
			description:
				"Shows your best time (PR) and the best on Titan (WR) in the side panel, in MvM and on Deathrun maps. In MvM also the stars you can still get.",
		}),
		flag("mvmTimesPr", "Run Times: PR", true, {
			shownWhen: { key: "mvmTimes", value: true },
		}),
		flag("mvmTimesWr", "Run Times: WR", true, {
			shownWhen: { key: "mvmTimes", value: true },
		}),
		flag("mvmTimesStars", "Run Times: Stars", true, {
			shownWhen: { key: "mvmTimes", value: true },
		}),
	]),
	...rows("chat", GAME, [
		flag("globalChat", "Global Chat", true),
		flag("hideChat", "Server Chat", false, { inverted: true }),
		flag("botChat", "Bot Chat", true),
		flag("voiceChat", "Voice Commands", true, {
			description: "Show teammates' voice commands in chat.",
		}),
		flag("chatBubbles", "Chat Bubbles", true, {
			description: "Show chat bubbles above other players.",
		}),
		flag("tips", "Tips", true),
		flag("tradeAds", "Trade Ads", true, {
			description:
				"See trade ads in game chat, and have your listings shown there.",
		}),
		{
			default: 1,
			key: "chatPrefix" as const,
			label: "Chat Prefix",
			options: CHAT_PREFIXES,
			type: "choice" as const,
		},
		flag("shortChatPrefix", "Short Chat Prefixes", false),
	]),
	...rows("notifications", GAME, [
		flag("itemNotifications", "Items", true),
		flag("connectNotifications", "Connects", true),
		flag("unreadNotifications", "Unread Inbox", true),
		flag("roundNotifications", "Round/Wave End Summary", true),
		flag("contractSummary", "Contract Summary", true, {
			description:
				"Which of your contracts moved, and by how much, in chat at the end of a round or wave.",
		}),
		flag("campaignNotifications", "Others' Campaign Contracts", true, {
			description:
				"When other players finish a campaign contract or pack, in chat.",
		}),
		flag("petMessages", "Pet Stadium", true, {
			description:
				"A battle for the pet stadium of the map you play, round by round on your screen, and a line in chat when a pet of yours could take it, twice a map at most.",
		}),
		flag("waveNotifications", "Current Wave", true),
		pick("levelUpNotifications", "Level Up", 1, [
			"Off",
			"Hud & Menu",
			"Menu",
			"Hud",
		]),
		flag("tankNotifications", "Tank Health", true),
		flag("missions", "Team Contract", true),
	]),
	...rows("items", GAME, [
		pick("loadoutPreset", "Loadout Preset", 0, [..."ABCDEFGH"]),
		flag("autoConvert", "Auto Convert Gems", false, {
			description: "Gem drops are automatically converted to credits.",
		}),
		// The server opens them (#2281): apps/server services/bulk-jobs/auto.ts.
		flag("autoOpenChests", "Open Chests Automatically", false, {
			description:
				"New chests open by themselves, also while you are offline. Chests you already have stay closed. For players 18 or older.",
		}),
		flag("autoHatchEggs", "Hatch Pet Eggs Automatically", false, {
			description:
				"New Pet Eggs hatch by themselves, also while you are offline. Eggs you already have stay closed. For players 18 or older.",
		}),
		flag("reloadConsumable", "Reload Consumable", false, {
			description: "Automatically refill your consumable slot.",
		}),
		pick("footprints", "Footprints", 0, FOOTPRINTS, {
			description: "The footprints you leave behind. In game: !footprints.",
		}),
		{
			...percent("killstreakAmount", "Killstreak on Spawn", 0),
			default: 0,
			description:
				"The killstreak you spawn with, 0 for none. In game: !ks <number>.",
			step: 5,
			unit: "" as const,
		},
		pick("killstreakSheen", "Killstreak Sheen", 0, KILLSTREAK_SHEENS),
		pick("killstreakEffect", "Killstreaker", 0, KILLSTREAK_EFFECTS),
		flag("skinWeapons", "Skin Covers Weapons", true, {
			description:
				"Golden, Ice and Silver skins cover your weapons too. In game: !skins.",
		}),
		flag("glow", "Glow", false, {
			description:
				"A rainbow outline around you, on servers that have it. In game: !glow.",
		}),
	]),
	...rows("items", GAME, SIZE_SETTINGS, "plus"),
	...rows("sounds", GAME, SOUND_SETTINGS),
	...rows(
		"plus",
		["game", "site"],
		[
			{
				default: "",
				description: "Shown in front of your name in game chat.",
				key: "customTitle" as const,
				label: "Custom Title",
				maxLength: 32,
				type: "text" as const,
			},
			colour("customTitleColor", "Custom Title Colour"),
		],
		"plus"
	),
	...rows(
		"plus",
		SITE,
		[colour("nameColor", "Name Colour", "Your name on the website.")],
		"plus"
	),
	...rows(
		"plus",
		GAME,
		[
			...PLUS_CHAT_SETTINGS,
			colour(
				"chatPrefixColor",
				"Chat Prefix Colour",
				"Colour of your chat prefix in game, for stats, ranks and tags. In game: !pcolor."
			),
			pick("trailType", "Trail", 0, [
				"Disabled",
				"Solid",
				"Thick Outline",
				"Thin Outline",
			]),
			colour("trailColor", "Trail Colour"),
			...HUD_SETTINGS,
		],
		"plus"
	),
	...SERVER_CHOICE_SETTINGS,
	...rows(
		"look",
		["launcher", "site"],
		[
			{
				// The launcher has light, dark and system: draw `lightsout`,
				// `navy` and `classic` as dark.
				default: "system",
				key: "appearance" as const,
				label: "Appearance",
				options: [
					{ label: "System", value: "system" },
					{ label: "Light", value: "light" },
					{ label: "Dark", value: "dark" },
					{ label: "Lights out", value: "lightsout" },
					{ label: "Navy", value: "navy" },
					{ label: "Classic Titan", value: "classic" },
				],
				type: "choice" as const,
			},
		]
	),
	...rows("look", SITE, [
		{
			default: "grey",
			key: "accent" as const,
			label: "Accent Colour",
			options: colourNames("Titan blue"),
			type: "choice" as const,
		},
		{
			default: "grey",
			key: "navbar" as const,
			label: "Navigation Colour",
			options: colourNames("Default"),
			type: "choice" as const,
		},
		{
			default: 600,
			key: "navbarIntensity" as const,
			label: "Navigation Colour Intensity",
			max: 800,
			min: 100,
			step: 100,
			type: "integer" as const,
			unit: "" as const,
		},
		flag("navbarInverse", "Colour the Navigation Text", false),
		flag("fullWidth", "Full Width", false),
		pick("walletLeather", "Wallet Leather", 0, WALLET_LEATHERS),
	]),
	...rows("look", SITE, SITE_CHOICE_SETTINGS),
	...rows("privacy", SITE, PRIVACY_SETTINGS),
	...rows("trading", SITE, TRADE_OFFER_SETTINGS),
	...rows("feed", SITE, FEED_SETTINGS),
	// What others see of a staff or contributor role (#1242): site profiles, hover cards and
	// names, the target panel's rank, and the game chat icons (#1342; never a level, #1308).
	// Applied by the API (badge-choices.ts, chat-icons.ts), so no plugin reads them.
	...rows("badges", SITE, [
		flag("hideRoleIcons", "Role Icons", false, {
			description:
				"Show your role icons before your name in game chat: the staff star, the Titan+ heart and the Contributor diamond. Hidden, your name shows without them.",
			inverted: true,
		}),
		flag("hideContributorLevel", "Contributor Level", false, {
			description:
				"Show your contributor level on your profile. Hidden, others see the Contributor badge without a level. Game chat never shows levels.",
			inverted: true,
		}),
	]),
	...rows(
		"badges",
		SITE,
		[
			flag("hideAdminLevel", "Team level", false, {
				description:
					"Show your Team level and rank on your profile and on the target panel in game. Hidden, others see only the plain staff badge. Game chat never shows levels.",
				inverted: true,
			}),
			flag("undercover", "Undercover", false, {
				description:
					"Play without being recognised: no staff badge on the site, and no staff or contributor icon or admin rank in game. Staff tools still show your role.",
			}),
		],
		"mod"
	),
	...rows("launcher", LAUNCHER, [
		flag("autoUpdateContent", "Auto Update Content", true, {
			description: "Keep Titan content up to date by itself.",
		}),
		{
			default: "",
			description: "Added when the launcher starts TF2.",
			key: "launchOptions" as const,
			label: "Launch Options",
			maxLength: 512,
			type: "text" as const,
		},
	]),
];

type Listed = (typeof PLAYER_SETTINGS)[number];

export type PlayerSettingKey = Listed["key"];

/** A value for every key, as `GET /api/core/player-settings` answers them. */
export type PlayerSettingValues = {
	[D in Listed as D["key"]]: D["default"];
};

/** What a player has when they never chose. */
export const PLAYER_SETTING_DEFAULTS = Object.fromEntries(
	PLAYER_SETTINGS.map((setting) => [setting.key, setting.default])
) as PlayerSettingValues;

/** The settings one surface uses, in list order. */
export const playerSettingsFor = (
	surface: SettingSurface
): (PlayerSetting & { key: PlayerSettingKey })[] =>
	PLAYER_SETTINGS.filter((setting) =>
		(setting.usedBy as readonly SettingSurface[]).includes(surface)
	);

/** `GET /api/core/player-settings`, and the answer of a `PATCH`. */
export interface PlayerSettingsResponse {
	/** Options this player may not pick now, per choice setting. */
	lockedOptions: Partial<Record<PlayerSettingKey, (number | string)[]>>;
	/** Settings this player may not change now (they need Titan+). */
	lockedSettings: PlayerSettingKey[];
	/**
	 * Keys the player chose themselves. A client with a choice of its own from
	 * before accounts had the setting sends it only when the key is not here.
	 */
	saved: PlayerSettingKey[];
	/** When each key was last written (ISO 8601), for keys written since this was kept. */
	updatedAt: Partial<Record<PlayerSettingKey, string>>;
	/** Every key; the default where the player never chose. */
	values: PlayerSettingValues;
}

/** `PATCH /api/core/player-settings` body: only the keys that change, at least one. */
export type PlayerSettingsPatch = Partial<PlayerSettingValues>;

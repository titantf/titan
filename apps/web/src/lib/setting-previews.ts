/**
 * Which settings have a small drawing beside them, and which drawing (#1688).
 * Every setting of the shared list and every row of the settings pages is in
 * exactly one of the three lists here (setting-previews.test.ts), so a new
 * setting is a choice: draw it, or say why there is nothing to draw.
 * The drawings are in components/core/setting-preview. React-free.
 */
import { FEED_SETTING_KEYS } from "@hype/contracts/feed-settings";

import type { SettingsEntry } from "./settings-index";

/** Drawings of the website. */
export type SiteDrawing =
	| "feedPost"
	| "fullWidth"
	| "lite"
	| "menuDock"
	| "navbar"
	| "profileBadge"
	| "quiet"
	| "showFlair"
	| "siteSnow"
	| "wallet";

/** Drawings of the game's panels, the changed part marked. */
export type HudDrawing =
	| "countOrList"
	| "drops"
	| "killstreak"
	| "levelHud"
	| "levelHudAnimation"
	| "levelHudPercent"
	| "levelHudPlace"
	| "levelHudTitle"
	| "logo"
	| "mvmTimer"
	| "mvmTimes"
	| "panelInterval"
	| "panelMode"
	| "progress"
	| "sidePanel"
	| "sideRow"
	| "strangeHud"
	| "targetHud"
	| "targetHudSpawn";

/** Drawings of the game's chat, notices and menus, the changed part marked. */
export type ChatDrawing =
	| "chatLine"
	| "chatPrefix"
	| "levelUp"
	| "notice"
	| "roleIcons"
	| "roundSummary"
	| "shortPrefix";

/** Drawings of the game world: players, weapons, the map. */
export type WorldDrawing =
	| "buildingHat"
	| "chatBubble"
	| "effects"
	| "footprints"
	| "fov"
	| "gameSnow"
	| "gravestone"
	| "killstreaker"
	| "lowPerformance"
	| "pyroVision"
	| "respawnEffect"
	| "sheen"
	| "skinWeapon"
	| "spray"
	| "thirdPerson";

export type PreviewDrawing =
	ChatDrawing | HudDrawing | SiteDrawing | WorldDrawing;

/** What a preview shows: where a switch stands, or the value of a choice. */
export type PreviewValue = boolean | number | string;

/**
 * The name a setting goes by here: its key in the shared list, else the id of
 * its row without "setting-", else the name of the row.
 */
export const previewId = ({
	anchor,
	label,
}: Pick<SettingsEntry, "anchor" | "label">): string =>
	anchor?.replace("setting-", "") ?? label;

/** The settings with a drawing. */
export const SETTING_PREVIEWS: Readonly<Record<string, PreviewDrawing>> = {
	// Customization
	fullWidth: "fullWidth",
	lite: "lite",
	navbar: "navbar",
	navbarIntensity: "navbar",
	navbarInverse: "navbar",
	navDock: "menuDock",
	othersFlair: "showFlair",
	quietLook: "quiet",
	siteSnow: "siteSnow",
	walletLeather: "wallet",
	// Activity feed and Badges
	...Object.fromEntries(
		FEED_SETTING_KEYS.map((key) => [key, "feedPost"] as const)
	),
	hideAdminLevel: "profileBadge",
	hideContributorLevel: "profileBadge",
	hideRoleIcons: "roleIcons",
	undercover: "profileBadge",
	// Game, General
	buildingHats: "buildingHat",
	fov: "fov",
	gravestones: "gravestone",
	hideEffects: "effects",
	hideSprays: "spray",
	lowPerformance: "lowPerformance",
	pyroVision: "pyroVision",
	respawnEffectUntilDeath: "respawnEffect",
	snow: "gameSnow",
	thirdPerson: "thirdPerson",
	// Game, Hud
	levelHud: "levelHud",
	levelHudAnimation: "levelHudAnimation",
	levelHudPercent: "levelHudPercent",
	levelHudTitle: "levelHudTitle",
	levelHudX: "levelHudPlace",
	levelHudY: "levelHudPlace",
	logo: "logo",
	strangeHud: "strangeHud",
	targetHud: "targetHud",
	targetHudSpawn: "targetHudSpawn",
	// Game, Center Panel and Right Panel
	challengeNotifications: "progress",
	dropGems: "drops",
	dropLucky: "drops",
	dropXp: "drops",
	jobProgress: "progress",
	jobStats: "sideRow",
	missionProgress: "progress",
	missionStats: "sideRow",
	mvmTimer: "mvmTimer",
	mvmTimerClock: "mvmTimer",
	mvmTimes: "mvmTimes",
	mvmTimesPr: "mvmTimes",
	mvmTimesStars: "mvmTimes",
	mvmTimesWr: "mvmTimes",
	panelInterval: "panelInterval",
	panelMode: "panelMode",
	questNotifications: "progress",
	reanimators: "countOrList",
	sidePanel: "sidePanel",
	spectators: "countOrList",
	supplyFaucets: "sideRow",
	// Game, Chat
	botChat: "chatLine",
	chatBubbles: "chatBubble",
	chatPrefix: "chatPrefix",
	globalChat: "chatLine",
	hideChat: "chatLine",
	saySoundsChat: "chatLine",
	shortChatPrefix: "shortPrefix",
	tips: "chatLine",
	tradeAds: "chatLine",
	tradeChat: "chatLine",
	voiceChat: "chatLine",
	// Game, Notifications
	campaignNotifications: "notice",
	connectNotifications: "notice",
	contractSummary: "roundSummary",
	itemNotifications: "notice",
	levelUpNotifications: "levelUp",
	missions: "notice",
	petMessages: "notice",
	roundNotifications: "roundSummary",
	tankNotifications: "notice",
	unreadNotifications: "notice",
	waveNotifications: "notice",
	// Game, Items
	footprints: "footprints",
	killstreakAmount: "killstreak",
	killstreakEffect: "killstreaker",
	killstreakSheen: "sheen",
	skinWeapons: "skinWeapon",
};

const IN_GAME_CARD = "The Titan+ In-game card draws it large as you type.";

/** The settings whose own control or card already shows the result. */
export const OWN_PREVIEWS: Readonly<Record<string, string>> = {
	accent: "The page slice at the top of the card and the swatches show it.",
	appearance: "Each theme is its own tile, and the page slice shows the pick.",
	avatar: "The row shows the avatar itself.",
	"birthday-day": "The row shows your name with the birthday badge.",
	chatPrefixColor: IN_GAME_CARD,
	chatRainbowMessage: IN_GAME_CARD,
	chatRainbowName: IN_GAME_CARD,
	chatRainbowTag: IN_GAME_CARD,
	customTitle: IN_GAME_CARD,
	customTitleBlu: IN_GAME_CARD,
	customTitleBluColor: IN_GAME_CARD,
	customTitleColor: IN_GAME_CARD,
	customTitleRed: IN_GAME_CARD,
	customTitleRedColor: IN_GAME_CARD,
	joinMessage: IN_GAME_CARD,
	nameColor: "The card shows your name in the colour as you type.",
	"plus-banner": "The field shows the picture itself.",
	siteMusic: "Turning it on starts the music.",
	siteSounds: "Turning it on plays a sound.",
	skipChestRoll:
		"The chest and egg windows have the same switch, and show the animation or the result.",
	targetHudColor: IN_GAME_CARD,
	targetHudStatus: IN_GAME_CARD,
	trailColor: IN_GAME_CARD,
	trailType: IN_GAME_CARD,
};

const ACCOUNT = "About your account, not a look.";
const ADDRESS = "An address: nothing to see.";
const FACT = "A fact to copy, not a choice.";
const IN_GAME = "Shows on you in game; there is no picture of it here.";
const MESSAGES = "Picks which messages you get, not how they look.";
const PLAY = "Changes how the game plays, not how it looks.";
const SOUND = "A sound: nothing to see.";
const TYPED = "The text you type is what shows.";
const WHO_SEES = "Changes who may see it, not how it looks.";
const WHO_SENDS = "Changes who may send you offers, not a look.";
const WHO_WRITES = "Changes who may message you, not a look.";

/** The settings without a drawing, and why. */
export const NO_PREVIEW: Readonly<Record<string, string>> = {
	// General
	Address: ACCOUNT,
	age: ACCOUNT,
	bio: TYPED,
	"browser-notifications": MESSAGES,
	birthday: "A date; the row under it shows the badge.",
	email: ACCOUNT,
	"email-account": MESSAGES,
	"email-digest": MESSAGES,
	"email-news": MESSAGES,
	"email-recap": MESSAGES,
	"email-types": MESSAGES,
	"event-reminders": MESSAGES,
	"featured-stats": "The card lists the stats you picked, in their order.",
	"guild-giveaways": MESSAGES,
	"launcher-notifications": MESSAGES,
	"launcher-quiet": MESSAGES,
	"message-text": "Words in a notification, not a look.",
	Name: FACT,
	"new-votes": MESSAGES,
	"notification-topics": MESSAGES,
	"phone-notifications": MESSAGES,
	"plus-url": ADDRESS,
	SteamID: FACT,
	SteamID3: FACT,
	SteamID64: FACT,
	status: TYPED,
	"storm-reminders": MESSAGES,
	timezone: "Changes the hours that are written, not a look.",
	"user-id": FACT,
	username: TYPED,
	"vote-results": MESSAGES,
	"What's new": "Picks which numbers the menu shows, not how they look.",
	"wishlist-back": MESSAGES,
	"wishlist-sale": MESSAGES,
	// Privacy
	"Blocked players": ACCOUNT,
	friendsList: WHO_SEES,
	"open-gifts": ACCOUNT,
	privateContracts: WHO_SEES,
	privateInventory: WHO_SEES,
	privateMessages: WHO_WRITES,
	privateMessagesInGame: "The messages show in the game, not on the website.",
	privateProfile: WHO_SEES,
	readTicks: "Read ticks show under your messages in a private conversation.",
	Sessions: ACCOUNT,
	"steam-trade-url": ADDRESS,
	"titan-trade-url": ADDRESS,
	tradeOffersSteam: WHO_SENDS,
	tradeOffersTitan: WHO_SENDS,
	wishlist: WHO_SEES,
	// Customization
	menu: "Opens the editor of the menu, which shows the menu itself.",
	// Game
	afkAutoplay: PLAY,
	afkServerOffer: PLAY,
	amplifier: PLAY,
	autoConvert: PLAY,
	autoHatchEggs: PLAY,
	autoOpenChests: PLAY,
	autoSeed: PLAY,
	bodySize: IN_GAME,
	bunnyHop: PLAY,
	engineerPads: PLAY,
	entranceThemes: SOUND,
	glow: IN_GAME,
	handSize: IN_GAME,
	headSize: IN_GAME,
	levelUpSounds: SOUND,
	loadoutPreset: "Picks a loadout; the Loadout page draws what is in it.",
	lootSounds: SOUND,
	maHints: MESSAGES,
	mentionSound: SOUND,
	mentionSoundVolume: SOUND,
	mentionSounds: SOUND,
	merchantVoices: SOUND,
	music: SOUND,
	mute: SOUND,
	mvmAutoUpgrade: PLAY,
	mvmUpgradeOrder: PLAY,
	radioVolume: SOUND,
	reloadConsumable: PLAY,
	roundEndMusic: SOUND,
	roundStartMusic: SOUND,
	saySounds: SOUND,
	seasonalMusic: SOUND,
	torsoSize: IN_GAME,
	trailGun: PLAY,
	voicePitch: SOUND,
	volume: SOUND,
	zombieSkin: IN_GAME,
	// Launcher
	autoUpdateContent: "Works in the background: nothing to see.",
	launchOptions: TYPED,
	// Connections and Your data
	"Connected apps": ACCOUNT,
	Connections: ACCOUNT,
	"discord-chat": "Changes your name in our Discord chat, not on the website.",
	"discord-messages": MESSAGES,
	"Your apps": ACCOUNT,
	"Delete my account": ACCOUNT,
	"Export my data": ACCOUNT,
};

/** Whether a setting has a drawing beside it. */
export const hasPreview = (id: string): boolean =>
	Object.hasOwn(SETTING_PREVIEWS, id);

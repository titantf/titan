// Test data of a player's game settings for the Web shots workflow, the set
// "game-settings" of web-shots-fixtures.mjs: /settings/game with the defaults of
// @hype/contracts/player-settings and a level HUD moved to 40%, 6%. A change is
// kept for that one page and never reaches titan.tf.

import { signedInPage } from "./web-shots-signed-in.mjs";

const WORDS = /\s+/;
const all = (names, value) =>
	Object.fromEntries(names.split(WORDS).map((name) => [name, value]));

const ON = `afkAutoplay afkServerOffer autoUpdateContent botChat buildingHats bunnyHop
campaignNotifications challengeNotifications chatBubbles connectNotifications contractSummary
entranceThemes
feedAchievements feedAdvent feedAnniversaries feedBattlepass feedBirthday
feedBounties feedCards feedClimb feedCoinflips feedCollection feedCommunity
feedContracts feedCrafting feedDrops feedFlair feedGuildFounded
feedGuildJoins feedGuildOwner feedJackpots feedLevels feedLoadouts
feedMedals feedMissions feedPacks feedPlaytime feedPurchases feedRebirths
feedReputation feedSanta feedScreenshots feedSeasons feedThreads feedTitles
feedTrades feedUnusuals feedWeapons feedWeddings feedWorkshop globalChat
gravestones itemNotifications jobProgress jobStats levelHudTitle
levelUpSounds logo lootSounds maHints mentionSounds merchantVoices missionProgress missionStats missions
mvmAutoUpgrade mvmTimer mvmTimes mvmTimesPr mvmTimesStars mvmTimesWr
othersFlair petMessages questNotifications roundNotifications
roundEndMusic roundStartMusic saySounds saySoundsChat
seasonalMusic siteMusic siteSnow siteSounds skinWeapons snow strangeHud
supplyFaucets tankNotifications targetHud targetHudSpawn tips tradeAds
tradeChat trailGun unreadNotifications voiceChat waveNotifications`;

const OFF = `amplifier autoConvert autoHatchEggs autoOpenChests autoSeed chatRainbowMessage chatRainbowName
chatRainbowTag engineerPads fullWidth glow hideAdminLevel hideChat
hideContributorLevel hideEffects hideRoleIcons hideSprays levelHudPercent
lowPerformance mute navDock navbarInverse privateContracts privateInventory
privateProfile pyroVision quietLook reloadConsumable respawnEffectUntilDeath
shortChatPrefix skipChestRoll thirdPerson undercover zombieSkin`;

const VALUES = {
	...all(ON, true),
	...all(OFF, false),
	accent: "grey",
	appearance: "system",
	bodySize: 0,
	chatPrefix: 1,
	chatPrefixColor: "",
	customTitle: "",
	customTitleBlu: "",
	customTitleBluColor: "",
	customTitleColor: "",
	customTitleRed: "",
	customTitleRedColor: "",
	dropGems: 1,
	dropLucky: 1,
	dropXp: 1,
	footprints: 0,
	fov: 0,
	friendsList: "everyone",
	handSize: 0,
	headSize: 0,
	joinMessage: "",
	killstreakAmount: 0,
	killstreakEffect: 0,
	killstreakSheen: 0,
	launchOptions: "",
	levelHud: 1,
	levelHudAnimation: 1,
	levelHudX: 40,
	levelHudY: 6,
	levelUpNotifications: 1,
	loadoutPreset: 0,
	mentionSound: 0,
	mentionSoundVolume: 100,
	mvmTimerClock: 0,
	mvmUpgradeOrder: "",
	nameColor: "",
	navbar: "grey",
	navbarIntensity: 600,
	panelInterval: 8,
	panelMode: 1,
	privateMessages: "everyone",
	radioVolume: 100,
	reanimators: 1,
	sidePanel: 1,
	spectators: 1,
	targetHudColor: "",
	targetHudStatus: 0,
	torsoSize: 0,
	tradeOffersSteam: "unlisted",
	tradeOffersTitan: "unlisted",
	trailColor: "",
	trailType: 0,
	voicePitch: 100,
	volume: 100,
	walletLeather: 0,
};

const PATH = "/api/core/player-settings";
const WRITE = /^\/api\/core\/player-settings$/;

/** The game settings of one signed-in test player. */
export const gameSettings = (viewer) => () => {
	let values = VALUES;
	const read = () => ({
		lockedOptions: {},
		lockedSettings: [],
		saved: ["levelHudX", "levelHudY"],
		updatedAt: {},
		values,
	});
	return {
		reads: { "/api/core/viewer": () => viewer, [PATH]: read },
		writes: [
			{
				answer: (_, sent) => {
					values = { ...values, ...sent };
					return read();
				},
				method: "PATCH",
				path: WRITE,
			},
		],
	};
};

/** The account settings the Titan+ cards read, of a player with Titan+. */
const ACCOUNT = {
	birthday: { day: null, editableUntil: null, lockedUntil: null, month: null },
	customization: {
		dark: 0,
		darkSidebar: false,
		fullWidth: false,
		intensity: 600,
		inverseNavbar: false,
		navbar: "grey",
		theme: "grey",
	},
	game: {},
	general: {
		bio: "",
		contactEmail: "",
		statusText: "",
		timezone: "UTC",
		timezoneAuto: true,
		username: "Test Player",
	},
	identity: {
		avatar: "",
		joinedAt: null,
		legacyId: null,
		level: 1,
		name: "Test Player",
		steam2: "",
		steam3: "",
		steamId: "",
	},
	plus: {
		active: true,
		background: "",
		customTitle: "",
		customTitleColor: "",
		customUrl: "",
		nameColor: "",
		plusUntil: null,
		targetHudColor: "",
		trailColor: "",
		trailType: 0,
	},
	privacy: {
		privateInventory: false,
		privateProfile: false,
		tradeSecret: "",
		tradeUrl: "",
	},
	role: "user",
};

/** The Titan+ cards of /loadout/website, for a test player with Titan+. */
export const plusSettings = (viewer) => () => {
	const { reads, writes } = gameSettings({ ...viewer, plus: true })();
	return {
		pages: [signedInPage("/loadout/website", "SiteLook")],
		reads: { ...reads, "/api/core/settings": () => ACCOUNT },
		writes,
	};
};

// Option lists shared by the settings pages (mirror apps/server/src/services/core/settings.ts).

export interface Option {
	label: string;
	value: number | string;
}

const opts = (labels: string[], start = 0): Option[] =>
	labels.map((label, i) => ({ label, value: i + start }));

export const STYLE_OPTIONS = opts([
	"Default",
	"Dark",
	"Light",
	"Lights Out",
	"Classic Titan",
]);

export const CHAT_PREFIX_OPTIONS: Option[] = [
	"None",
	"Random",
	"Level Tier",
	"Level",
	"XP",
	"Rank",
	"National Rank",
	"Credits",
	"Gems",
	"Kills",
	"Assists",
	"Deaths",
	"Rounds Won",
	"Kill-Death Ratio",
	"Robot Kills",
	"Robot Assists",
	"Robot Deaths",
	"Robot Kill-Death Ratio",
	"2 Letter Country Code",
	"3 Letter Country Code",
	"YouTuber",
	"Twitch Streamer",
	"Titan+",
	"Staff",
	"Mod",
	"Admin",
	"Developer",
].map((label, i) => ({ label, value: i - 1 }));

export const TRAIL_OPTIONS = opts([
	"Disabled",
	"Solid",
	"Thick Outline",
	"Thin Outline",
]);

export interface SettingDef {
	description?: string;
	/** Show the switch as ON when the stored value is false (e.g. hideEffects → "Particle Effects"). */
	inverted?: boolean;
	key: string;
	label: string;
	options?: Option[];
	seasonal?: boolean;
	type: "switch" | "select";
}

export interface SettingSection {
	description?: string;
	id: string;
	items: SettingDef[];
	title: string;
}

const DROP = opts(["Off", "All", "Summary", "Total"]);
const LIST_COUNT = opts(["Off", "List", "Count"]);

/** In-game preferences (legacy settings_game.php sections, same labels). */
export const GAME_SECTIONS: SettingSection[] = [
	{
		id: "general",
		items: [
			{ key: "thirdPerson", label: "Third Person", type: "switch" },
			{ key: "pyroVision", label: "Pyrovision", type: "switch" },
			{
				description: "Show custom particle effects.",
				inverted: true,
				key: "hideEffects",
				label: "Particle Effects",
				type: "switch",
			},
			{
				description: "Show the Today feed when you connect.",
				key: "helpMenu",
				label: "Today Feed",
				type: "switch",
			},
			{
				description: "Only active during Christmas seasonal events.",
				key: "snow",
				label: "Snow/Fog",
				seasonal: true,
				type: "switch",
			},
		],
		title: "General",
	},
	{
		id: "hud",
		items: [
			{ key: "targetHud", label: "Target Hud", type: "switch" },
			{
				description: "Shows your own hud 5 seconds after respawning.",
				key: "targetHudSpawn",
				label: "Target Hud on Spawn",
				type: "switch",
			},
			{
				key: "levelHud",
				label: "Level Hud",
				options: opts([
					"Off",
					"Level XP Bar",
					"Level XP",
					"XP Bar",
					"XP",
					"Level",
				]),
				type: "select",
			},
			{
				key: "levelHudAnimation",
				label: "Level Hud Animation",
				options: opts(["Static", "Basic", "Inverse", "Matrix"]),
				type: "select",
			},
			{ key: "levelHudPercent", label: "Level Hud Percent", type: "switch" },
			{
				description: "Shows the logo bottom-left 5 seconds after respawning.",
				key: "logo",
				label: "Logo",
				type: "switch",
			},
		],
		title: "Hud",
	},
	{
		id: "center",
		items: [
			{ key: "dropXp", label: "XP", options: DROP, type: "select" },
			{ key: "dropGems", label: "Gems", options: DROP, type: "select" },
			{ key: "dropLucky", label: "Lucky Coins", options: DROP, type: "select" },
			{ key: "syncNotifications", label: "Syncs", type: "switch" },
			{ key: "questNotifications", label: "Quest Progress", type: "switch" },
			{
				key: "challengeNotifications",
				label: "Challenge Progress",
				type: "switch",
			},
			{ key: "missionProgress", label: "Mission Progress", type: "switch" },
			{ key: "jobProgress", label: "Job Progress", type: "switch" },
		],
		title: "Center Panel",
	},
	{
		id: "right",
		items: [
			{
				key: "spectators",
				label: "Spectators",
				options: LIST_COUNT,
				type: "select",
			},
			{ key: "supplyFaucets", label: "Supply Faucets", type: "switch" },
			{
				key: "reanimators",
				label: "Reanimators",
				options: LIST_COUNT,
				type: "select",
			},
			{ key: "missionStats", label: "Mission Progress", type: "switch" },
			{ key: "jobStats", label: "Job Progress", type: "switch" },
		],
		title: "Right Panel",
	},
	{
		id: "chat",
		items: [
			{ key: "globalChat", label: "Global Chat", type: "switch" },
			{ inverted: true, key: "hideChat", label: "Server Chat", type: "switch" },
			{ key: "botChat", label: "Bot Chat", type: "switch" },
			{
				key: "chatBubbles",
				label: "Show chat bubbles above players",
				type: "switch",
			},
			{ key: "tips", label: "Tips", type: "switch" },
			{
				key: "levelTiers",
				label: "Chat Prefix",
				options: CHAT_PREFIX_OPTIONS,
				type: "select",
			},
			{ key: "shortChatPrefix", label: "Short Chat Prefixes", type: "switch" },
		],
		title: "Chat",
	},
	{
		id: "notifications",
		items: [
			{ key: "itemNotifications", label: "Items", type: "switch" },
			{ key: "connectNotifications", label: "Connects", type: "switch" },
			{ key: "unreadNotifications", label: "Unread Inbox", type: "switch" },
			{
				key: "roundNotifications",
				label: "Round/Wave End Summary",
				type: "switch",
			},
			{ key: "waveNotifications", label: "Current Wave", type: "switch" },
			{
				key: "levelUpNotifications",
				label: "Level Up",
				options: opts(["Off", "Hud & Menu", "Menu", "Hud"]),
				type: "select",
			},
			{ key: "tankNotifications", label: "Tank Health", type: "switch" },
			{ key: "missions", label: "Missions", type: "switch" },
		],
		title: "Notifications",
	},
	{
		id: "items",
		items: [
			{
				key: "loadoutPreset",
				label: "Loadout Preset",
				options: opts(["A", "B", "C", "D", "E", "F", "G", "H"]),
				type: "select",
			},
			{
				description: "Gem drops are automatically converted to credits.",
				key: "autoConvert",
				label: "Auto Convert Gems",
				type: "switch",
			},
			{
				description: "Automatically refill your consumable slot.",
				key: "reloadConsumable",
				label: "Reload Consumable",
				type: "switch",
			},
		],
		title: "Items",
	},
	{
		id: "sounds",
		items: [
			{
				description:
					"Battle Calls, Dispenser Themes, REMs. They download in game when you allow custom downloads, or with Titan Desktop.",
				inverted: true,
				key: "mute",
				label: "Custom Item Sounds",
				type: "switch",
			},
			{
				key: "volume",
				label: "Volume",
				options: Array.from({ length: 11 }, (_, i) => ({
					label: `${i * 10}%`,
					value: i * 10,
				})),
				type: "select",
			},
		],
		title: "Sounds",
	},
];

export const NOTIFICATION_FILTERS = {
	from: [
		["activity", "Activity"],
		["forum", "Forum"],
		["support", "Support"],
		["system", "System"],
		["team", "Team"],
		["market", "Market"],
		["trading", "Trading"],
		["casino", "Arcade"],
		["store", "Store"],
		["items", "Items"],
	] as const,
	years: [
		2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018, 2017, 2016, 2015,
	],
};

/** Notification centre page size (server first page and client pages). */
export const NOTIFICATIONS_PAGE_SIZE = 50;

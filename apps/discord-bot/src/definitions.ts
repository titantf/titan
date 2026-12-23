// Slash command definitions of the Discord bot. No imports on purpose: the
// registration script (register.ts) loads this file without the bot's config.

const OPTION_STRING = 3;
const OPTION_BOOLEAN = 5;
const OPTION_USER = 6;

export const BOARDS = ["overall", "dodgeball", "countries"] as const;
export type Board = (typeof BOARDS)[number];

export const BOARD_TITLES: Record<Board, string> = {
	countries: "Countries",
	dodgeball: "Dodgeball League",
	overall: "Top players",
};

/** Values of the /sharing `state` option. */
export const SHARING_STATES = ["on", "off"] as const;
export type SharingState = (typeof SHARING_STATES)[number];

const SHARING_LABELS: Record<SharingState, string> = { off: "Off", on: "On" };

/** Discord interaction contexts (where a command can be used). */
export const Context = {
	/** A DM with the bot itself. */
	BotDm: 1,
	/** A server channel. */
	Guild: 0,
	/** A DM or group DM between users (needs the user install). */
	PrivateChannel: 2,
} as const;

/** Discord installation types (who installed the application). */
export const Integration = {
	/** Added to a server. */
	GuildInstall: 0,
	/** Added to a user's own account: the commands follow that user. */
	UserInstall: 1,
} as const;

/**
 * Where every command is offered: servers, the bot's DM and other DMs, for a
 * server install and a user install alike. No command needs a server: each
 * one acts on the caller's own Discord id (taken from `member.user` in a
 * server and from `user` in a DM, see commands.ts) or on public data. A
 * command that ever needs the server (its roles or members, say) must use
 * { contexts: [Context.Guild], integration_types: [Integration.GuildInstall] }
 * and say why next to it.
 */
const EVERYWHERE = {
	contexts: [Context.Guild, Context.BotDm, Context.PrivateChannel],
	integration_types: [Integration.GuildInstall, Integration.UserInstall],
} as const;

/** The options of every command about one player (game/player-option.ts). */
const PLAYER_OPTIONS = [
	{
		description: "A Discord user who linked Steam and turned sharing on",
		name: "user",
		required: false,
		type: OPTION_USER,
	},
	{
		description: "Player name, SteamID or profile URL name",
		max_length: 64,
		name: "player",
		required: false,
		type: OPTION_STRING,
	},
] as const;

/** The option of /item and /market. */
const ITEM_OPTION = {
	description: "The item's name, or part of it",
	max_length: 64,
	name: "name",
	required: true,
	type: OPTION_STRING,
} as const;

/** Body for PUT /applications/{id}/commands (register.ts). */
export const COMMAND_DEFINITIONS = [
	{
		...EVERYWHERE,
		description: "Show the top 10 of a leaderboard",
		name: "leaderboard",
		options: [
			{
				choices: BOARDS.map((b) => ({ name: BOARD_TITLES[b], value: b })),
				description: "Which leaderboard (default: top players)",
				name: "board",
				required: false,
				type: OPTION_STRING,
			},
		],
		type: 1,
	},
	{
		...EVERYWHERE,
		description: "Show a player's rank and stats",
		name: "rank",
		options: PLAYER_OPTIONS,
		type: 1,
	},
	{
		...EVERYWHERE,
		description: "Show a player's level, playtime, guild and badges",
		name: "profile",
		options: PLAYER_OPTIONS,
		type: 1,
	},
	{
		...EVERYWHERE,
		description: "Show the current season, your rank in it and the top players",
		name: "season",
		type: 1,
	},
	{
		...EVERYWHERE,
		description: "Show your running contracts and how far each one is",
		name: "contracts",
		type: 1,
	},
	{
		...EVERYWHERE,
		description: "Show this week's community goal and the top players",
		name: "challenge",
		type: 1,
	},
	{
		...EVERYWHERE,
		description: "Show a guild: members, XP and its top members",
		name: "guild",
		options: [
			{
				description: "The guild's tag, like TTN",
				max_length: 8,
				name: "tag",
				required: true,
				type: OPTION_STRING,
			},
			{
				description: "Join it with the invite it sent you (only you see this)",
				name: "accept",
				required: false,
				type: OPTION_BOOLEAN,
			},
		],
		type: 1,
	},
	{
		...EVERYWHERE,
		description: "Show an item and its shop price",
		name: "item",
		options: [ITEM_OPTION],
		type: 1,
	},
	{
		...EVERYWHERE,
		description: "Show an item's market: listings, buy orders and sales",
		name: "market",
		options: [ITEM_OPTION],
		type: 1,
	},
	{
		...EVERYWHERE,
		description: "Show your items and what they are worth (only you see it)",
		name: "inventory",
		type: 1,
	},
	{
		...EVERYWHERE,
		description: "Show your credits, gems and coins (only you see it)",
		name: "wallet",
		type: 1,
	},
	{
		...EVERYWHERE,
		description: "Show the events running now and the next ones",
		name: "events",
		type: 1,
	},
	{
		...EVERYWHERE,
		description: "Show the servers that are up, and join one",
		name: "servers",
		type: 1,
	},
	{
		...EVERYWHERE,
		description: "Report a bug, with screenshots",
		name: "bug",
		type: 1,
	},
	{
		...EVERYWHERE,
		description: "Open a support ticket",
		name: "ticket",
		type: 1,
	},
	{
		...EVERYWHERE,
		description: "Link your Discord account to your Steam account",
		name: "link",
		type: 1,
	},
	{
		...EVERYWHERE,
		description: "Remove the link between your Discord and Steam accounts",
		name: "unlink",
		type: 1,
	},
	{
		...EVERYWHERE,
		description: "Let others see your rank and profile, or stop it",
		name: "sharing",
		options: [
			{
				choices: SHARING_STATES.map((s) => ({
					name: SHARING_LABELS[s],
					value: s,
				})),
				description:
					"On or Off (default: Off). Leave empty to see your setting",
				name: "state",
				required: false,
				type: OPTION_STRING,
			},
		],
		type: 1,
	},
	{
		...EVERYWHERE,
		description: "List the bot's commands",
		name: "help",
		type: 1,
	},
] as const;

// Slash command definitions of the Discord bot. No imports on purpose: the
// registration script (register.ts) loads this file without the bot's config.

const OPTION_STRING = 3;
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
		options: [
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
		],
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
		description: "Let others see your rank with /rank user, or stop it",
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
] as const;

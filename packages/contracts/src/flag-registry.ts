// Feature flag registry without zod, for client bundles (`@hype/contracts/flags`
// re-exports it next to its schemas).
//
// Every flag the code knows is listed here with a description and its
// default. The server stores only overrides (collection `feature_flags`);
// a key that is not in this list is refused. Names and defaults are in
// ./flag-keys, which client code takes unless it shows the descriptions.

import {
	FEATURE_FLAG_DEFAULTS,
	FEATURE_FLAG_KEYS,
	type FeatureFlagKey,
	type FeatureFlags,
} from "./flag-keys";

export {
	defaultFeatureFlags,
	FEATURE_FLAG_KEYS,
	type FeatureFlagKey,
	type FeatureFlags,
	isFeatureFlagKey,
	overlayFeatureFlags,
} from "./flag-keys";

export interface FeatureFlagDefinition {
	/** Value used while no admin has set the flag. */
	default: boolean;
	/** One line for the admin page: what switching it off hides. */
	description: string;
	/** What staff call it on the admin page and in its search. */
	name: string;
	/**
	 * The game plugin that is this feature and nothing else, without `.smx`
	 * (titantf/titan#329): while the flag is off, every game server unloads it
	 * from its next map change on.
	 */
	plugin?: string;
}

/** A free mention sound named after an app (./mention-sounds, #2013). */
const appSound = (key: FeatureFlagKey, app: string): FeatureFlagDefinition => ({
	default: FEATURE_FLAG_DEFAULTS[key],
	description: `The free ${app} mention sound: in the Mention Sound slot, on the site and in game. Off takes it away from everyone at once; who picked it hears Titan's own sound.`,
	name: `${app} mention sound`,
});

export const FEATURE_FLAGS = {
	challengeNow: {
		default: FEATURE_FLAG_DEFAULTS.challengeNow,
		description:
			"Challenge now on mission and contract pages: an empty server changes to what the player wants to play, is kept for them, and the site connects them. Off hides the buttons and changes no server any more; a server that is ready already is still kept until its time is up.",
		name: "Challenge now",
	},
	crossServerChat: {
		default: FEATURE_FLAG_DEFAULTS.crossServerChat,
		description:
			"Cross-server chat: every public chat line in game goes to all Titan servers and the website's Global channel, shown there after a grey (place - server) tag. Team chat and commands stay local, and bans, gags and mutes stop a player's lines on every server. Off keeps public lines on their own server; !gc still sends one line everywhere.",
		name: "Cross-server chat",
	},
	botOrders: {
		default: FEATURE_FLAG_DEFAULTS.botOrders,
		description:
			"The trade bot takes new orders: keys and metal for gems, credits or Titan+. Off pauses new orders only: the site refuses them and tells players not to send items. Orders made before the pause are still accepted, checked, paid out, refunded and cancelled as usual. Withdrawals have their own switch, Trade bot withdrawals.",
		name: "Trade bot orders",
	},
	botWithdrawals: {
		default: FEATURE_FLAG_DEFAULTS.botWithdrawals,
		description:
			"The trade bot sends the metal withdrawals staff approved for it, once the server is set up for that. Off stops the bot at once: nothing is approved, handed out or sent. Offers already sent are followed to their end, and staff still deliver by hand.",
		name: "Trade bot withdrawals",
	},
	wearLoadouts: {
		default: FEATURE_FLAG_DEFAULTS.wearLoadouts,
		description:
			"TF2 loadouts in game: a player wears the loadout they built on /loadout on every Titan server, for free, looks only. Off takes them all away: the servers give nothing and everyone wears their own Steam items. One server alone is switched off with its own setting.",
		name: "TF2 loadouts in game",
		plugin: "titan-tf2loadout",
	},
	mine: {
		default: FEATURE_FLAG_DEFAULTS.mine,
		description:
			"Australium Mine on /arcade/mine: hit the rock for ore, buy helpers with it and smelt it for credits inside the weekly cap of the arcade games. Off hides the page and refuses digging, buying and smelting; every player's ore and helpers stay as they are.",
		name: "Australium Mine",
	},
	fishing: {
		default: FEATURE_FLAG_DEFAULTS.fishing,
		description:
			"The Old Pond on /arcade/fishing: cast a line, strike when the float dips, reel things in and sell them for credits inside the weekly cap of the arcade games. Off hides the page and refuses casting, reeling and selling; every player's basket and catch book stay as they are.",
		name: "The Old Pond",
	},
	auctions: {
		default: FEATURE_FLAG_DEFAULTS.auctions,
		description:
			"Auction house on /market/auctions: players put their own items up for auction and bid credits, which are held until they are outbid. Off hides the pages and refuses new auctions and bids; auctions that already run still end on time and pay out.",
		name: "Player auctions",
	},
	houseAuctions: {
		default: FEATURE_FLAG_DEFAULTS.houseAuctions,
		description:
			"Titan's own auctions on /market/auctions: staff put up an item with a start, an end and a starting bid on /admin/commerce/auctions, players bid credits and Titan keeps the winning bid. Works with or without auctions of players. Off hides them and refuses new ones and bids; auctions that already run still end on time and the winner gets the item.",
		name: "Titan's own auctions",
	},
	liveTrades: {
		default: FEATURE_FLAG_DEFAULTS.liveTrades,
		description:
			"Live trading on /trading/live: two players sit at one table, put items, credits and gems on it, talk, and swap after both pressed Ready and Confirm. Off hides the pages and invites and refuses new presses; nothing on a table is held, so open tables just end.",
		name: "Live trading",
	},
	bingo: {
		default: FEATURE_FLAG_DEFAULTS.bingo,
		description:
			"Bingo on /arcade/bingo (18+): a draw every half hour with one free card each and more for Lucky Coins, and a line in the chat of all game servers before a draw and with its winners. Off hides the pages and gives out no cards; a draw with cards in it is still played to its end and paid.",
		name: "Bingo",
	},
	roulette: {
		default: FEATURE_FLAG_DEFAULTS.roulette,
		description:
			"Roulette on /arcade/roulette (18+): three tables with one shared round each, played with Lucky Coins. Off hides the pages and refuses new bets; a round with bets in it is still spun and paid. While it is off, admins can still open /arcade/roulette and play with their own Lucky Coins to try it out.",
		name: "Roulette",
	},
	blackjack: {
		default: FEATURE_FLAG_DEFAULTS.blackjack,
		description:
			"Blackjack on /arcade/blackjack (18+): three tables with up to seven players each against the dealer, played with Lucky Coins. Off hides the pages and refuses new bets and moves; a round with bets in it is still played to its end and paid. While it is off, admins can still open /arcade/blackjack and play with their own Lucky Coins to try it out.",
		name: "Blackjack",
	},
	poker: {
		default: FEATURE_FLAG_DEFAULTS.poker,
		description:
			"Poker on /arcade/poker (18+): No Limit Texas Hold'em at three tables with six seats each, played between players with Lucky Coins. The house takes nothing. Off hides the pages and gives every coin back at each table a player sits at; a player can also still leave a table. While it is off, admins can still open /arcade/poker and play with their own Lucky Coins to try it out, and a table with only admins stays open.",
		name: "Poker",
	},
	crash: {
		default: FEATURE_FLAG_DEFAULTS.crash,
		description:
			"Crash on /arcade/crash (18+): three tables with one shared round each, played with Lucky Coins. Off hides the pages and refuses new bets; a round that runs can still be cashed out and ends as always.",
		name: "Crash",
	},
	rhythm: {
		default: FEATURE_FLAG_DEFAULTS.rhythm,
		description:
			"Hold the Beat on /arcade/rhythm (18+): a rhythm game of 40 seconds, played with Lucky Coins, and free to practise. Off hides the pages and refuses new rounds; a round that runs can still be finished and is paid.",
		name: "Hold the Beat",
	},
	mines: {
		default: FEATURE_FLAG_DEFAULTS.mines,
		description:
			"Mines on /arcade/mines (18+): 25 tiles with hidden mines, played with Lucky Coins. Off hides the pages and refuses new bets; an open round can still be played on and cashed out.",
		name: "Mines",
	},
	plinko: {
		default: FEATURE_FLAG_DEFAULTS.plinko,
		description:
			"Plinko on /arcade/plinko (18+): a ball falls through pegs into a slot that pays, played with Lucky Coins. Off hides the pages and refuses new bets; no round stays open.",
		name: "Plinko",
	},
	slide: {
		default: FEATURE_FLAG_DEFAULTS.slide,
		description:
			"Slide on /arcade/slide (18+): pick a target and a reel stops on a multiplier, played with Lucky Coins. Off hides the pages and refuses new bets; no round stays open.",
		name: "Slide",
	},
	mentionSoundSkype: appSound("mentionSoundSkype", "Skype"),
	mentionSoundTeams: appSound("mentionSoundTeams", "Microsoft Teams"),
	mentionSoundDiscord: appSound("mentionSoundDiscord", "Discord"),
	mentionSoundWhatsapp: appSound("mentionSoundWhatsapp", "WhatsApp"),
	mentionSoundTelegram: appSound("mentionSoundTelegram", "Telegram"),
	mentionSoundSlack: appSound("mentionSoundSlack", "Slack"),
	mentionSoundMsn: appSound("mentionSoundMsn", "MSN Messenger"),
	mentionSoundIcq: appSound("mentionSoundIcq", "ICQ"),
	mentionSoundSteam: appSound("mentionSoundSteam", "Steam"),
} as const satisfies Record<FeatureFlagKey, FeatureFlagDefinition>;

/**
 * The game plugins of the features that are off, without `.smx`. Only a clear
 * `false` switches one off: a value that is missing changes nothing.
 */
export const pluginsOffByFlags = (flags: FeatureFlags): string[] =>
	FEATURE_FLAG_KEYS.flatMap((key) => {
		const { plugin }: FeatureFlagDefinition = FEATURE_FLAGS[key];
		return plugin && flags[key] === false ? [plugin] : [];
	});

/** One flag as the admin page lists it (`GET /api/admin/flags`). */
export interface AdminFeatureFlag<D = string> {
	default: boolean;
	description: string;
	enabled: boolean;
	key: FeatureFlagKey;
	/** Null while the flag was never set (the default applies). */
	updatedAt: D | null;
	updatedBy: string | null;
}

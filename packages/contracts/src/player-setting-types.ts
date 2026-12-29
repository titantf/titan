/**
 * The shape of a player setting and the sections they are shown in, for the
 * list in `player-settings.ts` (which re-exports them), its long option lists,
 * and the builders its rows are written with.
 *
 * No imports: client code loads this file (zod-free.test.ts).
 */

/** Where a setting does something. */
export type SettingSurface = "game" | "launcher" | "site";

/** Who may change a setting, or pick one of its options. Staff count as Titan+. */
export type SettingAccess = "admin" | "everyone" | "mod" | "plus" | "root";

export type SettingSectionId =
	| "badges"
	| "center"
	| "chat"
	| "feed"
	| "general"
	| "hud"
	| "items"
	| "launcher"
	| "look"
	| "notifications"
	| "plus"
	| "privacy"
	| "right"
	| "sounds"
	| "trading";

/**
 * What a chat prefix shows of the player, by its name in the game's
 * `social.prefixes`: an option that needs one is only offered to a player who
 * has it (#814).
 */
export type ChatPrefixNeed =
	| "guild"
	| "seasonBadge"
	| "seasonHigh"
	| "seasonRank"
	| "title";

export interface SettingOption<V extends number | string = number | string> {
	/** Left out when everyone may pick it. */
	access?: SettingAccess;
	/** The feature flag staff switch this option off with, for everyone (#2013). */
	flag?: string;
	label: string;
	/** Only a player who has this may pick it. */
	needs?: ChatPrefixNeed;
	value: V;
}

interface Common {
	access: SettingAccess;
	description?: string;
	label: string;
	section: SettingSectionId;
	/** Only offered while another setting of the list has this value. */
	shownWhen?: { key: string; value: boolean | number | string };
	usedBy: readonly SettingSurface[];
}

interface BooleanKind {
	default: boolean;
	/** The stored value says "hide" or "mute": draw the switch on when it is false. */
	inverted?: boolean;
	/**
	 * The default changed after the database had filled in the old one, so a
	 * stored value counts only with its write time (every write stamps it).
	 */
	needsStamp?: boolean;
	/** Only does something during a seasonal event. */
	seasonal?: boolean;
	type: "boolean";
}

interface IntegerKind {
	default: number;
	max: number;
	min: number;
	step: number;
	type: "integer";
	unit: "%" | "";
}

interface ChoiceKind<V extends number | string = number | string> {
	default: V;
	options: readonly SettingOption<V>[];
	type: "choice";
}

/** Six hex digits without `#` (`alpha`: or eight, RRGGBBAA), or empty for the normal colour. */
interface ColourKind {
	alpha?: boolean;
	default: string;
	type: "colour";
}

/** One line of text without control characters. */
interface TextKind {
	default: string;
	maxLength: number;
	type: "text";
}

export type PlayerSetting = Common & { key: string } & (
		| BooleanKind
		| ChoiceKind
		| ColourKind
		| IntegerKind
		| TextKind
	);

/** Sections in the order they are shown. */
export const PLAYER_SETTING_SECTIONS: readonly {
	id: SettingSectionId;
	title: string;
}[] = [
	{ id: "general", title: "General" },
	{ id: "hud", title: "Hud" },
	{ id: "center", title: "Center Panel" },
	{ id: "right", title: "Right Panel" },
	{ id: "chat", title: "Chat" },
	{ id: "notifications", title: "Notifications" },
	{ id: "items", title: "Items" },
	{ id: "sounds", title: "Sounds" },
	{ id: "plus", title: "Titan+" },
	{ id: "look", title: "Look and Feel" },
	{ id: "privacy", title: "Privacy" },
	{ id: "trading", title: "Trading" },
	{ id: "feed", title: "Activity Feed" },
	{ id: "badges", title: "Badges" },
	{ id: "launcher", title: "Launcher" },
];

const OFFER_CHOICES: readonly SettingOption<string>[] = [
	{ label: "Everyone", value: "everyone" },
	{ label: "Friends only", value: "friends" },
	{ label: "Unlisted", value: "unlisted" },
	{ label: "Private", value: "private" },
];

/** Who can send the player trade offers, on Titan and on Steam (#1738). */
export const TRADE_OFFER_SETTINGS = [
	{
		default: "unlisted",
		description:
			"Everyone and Friends only show Send trade offer on your profile. Unlisted: only players with your Titan trade URL. Private: nobody.",
		key: "tradeOffersTitan" as const,
		label: "Who can send me offers on Titan",
		options: OFFER_CHOICES,
		type: "choice" as const,
	},
	{
		default: "unlisted",
		description:
			"Everyone and Friends only show Send trade offer on your profile. Unlisted: only players whose trade request you accept in game get your Steam link. Private: nobody. A link someone already has keeps working until you make a new one on Steam.",
		key: "tradeOffersSteam" as const,
		label: "Who can send me offers on Steam",
		options: OFFER_CHOICES,
		type: "choice" as const,
	},
];

/** What a player may show in front of their name in game chat, from -1. */
export const CHAT_PREFIXES: readonly SettingOption<number>[] = [
	{ label: "None", value: -1 },
	{ label: "Random", value: 0 },
	{ label: "Level Tier", value: 1 },
	{ label: "Level", value: 2 },
	{ label: "XP", value: 3 },
	{ label: "Career Rank", value: 4 },
	{ label: "National Rank", value: 5 },
	{ label: "Credits", value: 6 },
	{ label: "Gems", value: 7 },
	{ label: "Kills", value: 8 },
	{ label: "Assists", value: 9 },
	{ label: "Deaths", value: 10 },
	{ label: "Rounds Won", value: 11 },
	{ label: "Kill-Death Ratio", value: 12 },
	{ label: "Robot Kills", value: 13 },
	{ label: "Robot Assists", value: 14 },
	{ label: "Robot Deaths", value: 15 },
	{ label: "Robot Kill-Death Ratio", value: 16 },
	{ label: "2 Letter Country Code", value: 17 },
	{ label: "3 Letter Country Code", value: 18 },
	{ label: "YouTuber", value: 19 },
	{ label: "Twitch Streamer", value: 20 },
	{ access: "plus", label: "Titan+", value: 21 },
	{ access: "mod", label: "Staff", value: 22 },
	{ access: "mod", label: "Mod", value: 23 },
	{ access: "admin", label: "Admin", value: 24 },
	{ access: "root", label: "Developer", value: 25 },
	// Everyone may pick it; the tag shows for a Contributor, "I ♥ Contributors"
	// for the rest, like YouTuber (#814, #1342).
	{ label: "Contributor", value: 26 },
	// What a player has earned (#814), as ready text from the API.
	{ label: "Season Rank", needs: "seasonRank", value: 27 },
	{ label: "Season High", needs: "seasonHigh", value: 28 },
	// 29 was Rebirth, gone with the R mark (#1916): never use the number again.
	{ label: "Guild Tag", needs: "guild", value: 30 },
	{ label: "Season Badge", needs: "seasonBadge", value: 31 },
	// The title they wear, else the newest one they were awarded.
	{ label: "Title", needs: "title", value: 32 },
];

/** Colour names of the old site; `grey` is its word for "no colour". */
export const colourNames = (grey: string): readonly SettingOption<string>[] => [
	{ label: grey, value: "grey" },
	{ label: "Red", value: "red" },
	{ label: "Yellow", value: "yellow" },
	{ label: "Green", value: "green" },
	{ label: "Cyan", value: "cyan" },
	{ label: "Teal", value: "teal" },
	{ label: "Cobalt", value: "blue" },
	{ label: "Indigo", value: "indigo" },
	{ label: "Purple", value: "purple" },
	{ label: "Pink", value: "pink" },
	{ label: "Orange", value: "orange" },
	{ label: "Brown", value: "brown" },
];

/**
 * Footprints by stored number (#1494): titan-cosmetics/footprints.sp holds the
 * game's value of each, in this order. Only add at the end, after Random too.
 */
export const FOOTPRINTS = [
	"Off",
	"Team Based",
	"Blue",
	"Light Blue",
	"Yellow",
	"Corrupted Green",
	"Dark Green",
	"Lime",
	"Brown",
	"Oak Tree Brown",
	"Flames",
	"Cream",
	"Pink",
	"Satan's Blue",
	"Purple",
	"4 8 15 16 23 42",
	"Ghost In The Machine",
	"Holy Flame",
	"Random",
];

/** Killstreak sheens by the game's own number (#416). */
export const KILLSTREAK_SHEENS = [
	"Off",
	"Team Shine",
	"Deadly Daffodil",
	"Manndarin",
	"Mean Green",
	"Agonizing Emerald",
	"Villainous Violet",
	"Hot Rod",
];

/** Killstreakers: the game's own number is 2001 more (#416). */
export const KILLSTREAK_EFFECTS = [
	"Off",
	"Fire Horns",
	"Cerebral Discharge",
	"Tornado",
	"Flames",
	"Singularity",
	"Incinerator",
	"Hypno-Beam",
];

/* --------------------------------- builders -------------------------------- */

export const flag = <K extends string>(
	key: K,
	label: string,
	fallback: boolean,
	extra: {
		description?: string;
		inverted?: boolean;
		needsStamp?: boolean;
		seasonal?: boolean;
		shownWhen?: Common["shownWhen"];
	} = {}
) => ({ ...extra, default: fallback, key, label, type: "boolean" as const });

export const percent = <K extends string>(
	key: K,
	label: string,
	min: number
) => ({
	default: 100,
	key,
	label,
	max: 100,
	min,
	step: 10,
	type: "integer" as const,
	unit: "%" as const,
});

/** A choice stored as a number: the options count up from 0. */
export const pick = <K extends string>(
	key: K,
	label: string,
	fallback: number,
	labels: readonly string[],
	extra: { description?: string; shownWhen?: Common["shownWhen"] } = {}
) => ({
	...extra,
	default: fallback,
	key,
	label,
	options: labels.map((text, value) => ({ label: text, value })),
	type: "choice" as const,
});

export const colour = <K extends string>(
	key: K,
	label: string,
	description?: string
) => ({
	default: "",
	...(description ? { description } : {}),
	key,
	label,
	type: "colour" as const,
});

/** Gives a section's rows what they share. */
export const rows = <T extends { key: string }>(
	section: SettingSectionId,
	usedBy: readonly SettingSurface[],
	items: readonly T[],
	access: SettingAccess = "everyone"
) => items.map((item) => ({ access, section, usedBy, ...item }));

/**
 * What stands after the level on the target HUD of a Titan+ player (#372), and
 * who may pick it. 0 keeps the title they wear, or nothing without one; the
 * plugins print the label of every other value.
 */
const HUD_STATUSES: readonly SettingOption<number>[] = [
	{ label: "Your Title", value: 0 },
	{ label: "Titan+", value: 1 },
	{ label: "Player", value: 2 },
	{ access: "root", label: "Founder", value: 3 },
];

/** The text of a HUD status, "" for the worn title and for a value that is no option. */
export const hudStatusText = (value: number): string =>
	HUD_STATUSES.find((option) => option.value === value && value !== 0)?.label ??
	"";

/** The look of a Titan+ player on the target HUD. */
export const HUD_SETTINGS = [
	{ ...colour("targetHudColor", "Target Hud Colour"), alpha: true },
	{
		default: 0,
		description:
			"What players who look at you read after your level. In game: !hudstatus.",
		key: "targetHudStatus" as const,
		label: "Target Hud Status",
		options: HUD_STATUSES,
		type: "choice" as const,
	},
];

const SIZES = ["Human", "Titan", "Titanic", "Titanium", "Titanest"];

/**
 * The Titan+ sizes of `!resizeme` (#1376): 1, 1.25, 2, 3.5 and 5 times. The
 * number is stored and is the row of `s_sSizes` in titan-cosmetics/resize.sp,
 * so only add at the end.
 */
export const SIZE_SETTINGS = [
	pick("bodySize", "Body Size", 0, SIZES, {
		description: "Your size. On servers with resizing. In game: !resizeme.",
	}),
	pick("headSize", "Head Size", 0, SIZES, {
		description: "On servers with resizing. In game: !head.",
	}),
	pick("torsoSize", "Torso Size", 0, SIZES, {
		description: "On servers with resizing. In game: !torso.",
	}),
	pick("handSize", "Hand Size", 0, SIZES, {
		description: "On servers with resizing. In game: !hands.",
	}),
];

/** Where the level HUD starts, in percent of the screen's width or height (#120). */
const place = <K extends string>(
	key: K,
	label: string,
	description: string
) => ({
	default: 3,
	description,
	key,
	label,
	max: 100,
	min: 0,
	step: 1,
	type: "integer" as const,
	unit: "%" as const,
});

/** What the level HUD shows after the level, and where it sits (#120). */
export const LEVEL_HUD_SETTINGS = [
	flag("levelHudPercent", "Level Hud Percent", false),
	flag("levelHudTitle", "Level Hud Title", true, {
		description: "Show your rank title after your level.",
	}),
	place(
		"levelHudX",
		"Level Hud Left",
		"How far from the left edge of the screen the level HUD starts."
	),
	place(
		"levelHudY",
		"Level Hud Top",
		"How far from the top edge of the screen the level HUD starts."
	),
];

/** What happens while a player is AFK: #1417, #181 and #1691. */
export const AFK_SETTINGS = [
	flag("afkAutoplay", "AFK Autoplay", true, {
		description:
			"On servers that have it, a bot plays for you while you are AFK. Any key gives control back, and what it does earns nothing on Titan.",
	}),
	flag("afkServerOffer", "AFK Server Offers", true, {
		description:
			"When you are AFK on a quiet server, offer you a busier one. In game: !hop lists them all.",
	}),
	flag("autoSeed", "Auto Seed", false, {
		description:
			"While you are AFK, move to the server that needs players most, for extra XP. You get a warning first and can cancel. In game: !autoseed.",
	}),
];

/** What others see of the player on the site (#149: the friends list). */
export const PRIVACY_SETTINGS = [
	flag("privateProfile", "Private Profile", false),
	flag("privateInventory", "Private Inventory", false),
	flag("privateContracts", "Private Contracts", false),
	{
		default: "everyone",
		description:
			"Your friends, followers and following lists. A private profile hides them from everyone but you.",
		key: "friendsList" as const,
		label: "Who can see my friends and follows",
		options: [
			{ label: "Everyone", value: "everyone" },
			{ label: "Friends only", value: "friends" },
			{ label: "Only me", value: "private" },
		] as readonly SettingOption<string>[],
		type: "choice" as const,
	},
	{
		default: "friends",
		description:
			"A private profile hides your wishlist from everyone but you and moderators, and players you blocked never see it.",
		key: "wishlist" as const,
		label: "Who can see my wishlist",
		options: [
			{ label: "Everyone", value: "everyone" },
			{ label: "Friends only", value: "friends" },
			{ label: "Only me", value: "private" },
		] as readonly SettingOption<string>[],
		type: "choice" as const,
	},
	{
		default: "everyone",
		description:
			"Players you blocked can never message you. Conversations you already have stay readable.",
		key: "privateMessages" as const,
		label: "Who can send me private messages",
		options: [
			{ label: "Everyone", value: "everyone" },
			{ label: "Friends only", value: "friends" },
			{ label: "Nobody", value: "nobody" },
		] as readonly SettingOption<string>[],
		type: "choice" as const,
	},
	flag("privateMessagesInGame", "Show private messages in game", true, {
		description:
			"A private message shows in your own chat while you play on Titan. Off, only the website tells you.",
	}),
	flag("readTicks", "Read ticks", true, {
		description:
			"Two ticks under a private message: it was read. Turning this off hides yours from others, and theirs from you.",
	}),
];

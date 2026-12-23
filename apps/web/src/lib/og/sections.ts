/**
 * Share cards of the site's sections (#435): the shop, the market, the
 * arcade, leaderboards and every other public page that has no card of its
 * own. Each section has a picture from the site's own art, a type tag, a
 * title and one line about it, drawn by lib/og/section-card.tsx at
 * /section-card/<key>. pageMetadata (lib/seo.ts) gives a page the card of
 * the longest section key its path starts with, unless the page passes its
 * own image; pages under no section keep the default card.
 */

export interface SectionCard {
	/** Alt text of the card. */
	alt: string;
	/** The card type in the Titan-blue tag ("Shop", "Arcade"). */
	kind: string;
	/** One line about the section, from the page's own description. */
	line: string;
	/** A picture under apps/web/public, cut to fill the panel. */
	picture: string;
	/** The section's name, as its page title says it. */
	title: string;
}

const SCENES = "/landing/scenes";

/** Keys are paths without the leading slash; "/market?tab=tf2" has its own key. */
export const SECTION_CARDS = {
	about: {
		alt: "About Titan: TF2 community servers since 2015",
		kind: "Titan",
		line: "Team Fortress 2 community servers in Asia, Europe, the Americas and Oceania since 2015.",
		picture: `${SCENES}/veterans.webp`,
		title: "About Titan",
	},
	activity: {
		alt: "The Titan community feed",
		kind: "Community",
		line: "Posts, events and announcements from the community.",
		picture: `${SCENES}/noticeboard.webp`,
		title: "Community feed",
	},
	advent: {
		alt: "Titan's Advent Calendar",
		kind: "Event",
		line: "One door a day until Christmas: play 30 minutes on a Titan server to open it.",
		picture: `${SCENES}/fireplace.webp`,
		title: "Advent Calendar",
	},
	arcade: {
		alt: "Titan's arcade: lottery, coinflips, jackpot and more",
		kind: "Arcade",
		line: "The weekly Lottery, Break the Safe, Coinflips, Super Jackpot, giveaways, the Farm and The Climb.",
		picture: `${SCENES}/excitement.webp`,
		title: "Arcade",
	},
	"arcade/giveaways": {
		alt: "Item giveaways hosted by Titan players",
		kind: "Giveaways",
		line: "Join a giveaway before it ends, or host your own from your TF2 inventory.",
		picture: `${SCENES}/excitement.webp`,
		title: "Giveaways",
	},
	battlepass: {
		alt: "Every Titan battle pass and its rewards",
		kind: "Battle pass",
		line: "Every battle pass Titan has run, with its full reward track tier by tier.",
		picture: `${SCENES}/halloween.webp`,
		title: "Battle passes",
	},
	bots: {
		alt: "News bots on Titan",
		kind: "News",
		line: "Bots that post game and community news to the Titan feed.",
		picture: `${SCENES}/noticeboard.webp`,
		title: "News bots",
	},
	brand: {
		alt: "The Titan brand kit",
		kind: "Brand",
		line: "The sword logo, Titan blue, two typefaces and wallpapers, free for videos, streams and press.",
		picture: "/art/banners/titan-hq.webp",
		title: "Brand kit",
	},
	calendar: {
		alt: "The Titan calendar of events and announcements",
		kind: "Calendar",
		line: "Townhall announcements and seasonal events, each with its banner and date.",
		picture: `${SCENES}/winter-trio.webp`,
		title: "Calendar",
	},
	commands: {
		alt: "Every command on Titan's TF2 servers",
		kind: "Commands",
		line: "Every player and staff command on Titan's servers in one searchable table.",
		picture: `${SCENES}/engineer.webp`,
		title: "Commands",
	},
	contracts: {
		alt: "Titan contracts: daily, campaign and the Contract market",
		kind: "Contracts",
		line: "Daily contracts that drop while you play, campaign sets and the Contract market.",
		picture: "/art/challenges/weekly-challenges.webp",
		title: "Contracts",
	},
	docs: {
		alt: "The Titan player docs",
		kind: "Docs",
		line: "Getting started, rules, commands, the economy, the casino, progression and the API.",
		picture: `${SCENES}/sniper.webp`,
		title: "Docs",
	},
	downloads: {
		alt: "Titan downloads: the launcher, sprays and art",
		kind: "Downloads",
		line: "The Titan Launcher and free downloads for your TF2: art, sprays and more.",
		picture: "/legends/art/launcher.webp",
		title: "Downloads",
	},
	drops: {
		alt: "Items Titan players found on the servers",
		kind: "Drops",
		line: "Drops, unboxes, crafts and rewards from the last 90 days, and the luckiest servers.",
		picture: `${SCENES}/winter-trio.webp`,
		title: "Recent drops",
	},
	emotes: {
		alt: "Emotes made by Titan players",
		kind: "Emotes",
		line: "Every emote made by Titan players. Use them as :name: in chat, posts and the forum.",
		picture: "/legends/art/taunts.webp",
		title: "Emotes",
	},
	events: {
		alt: "Community events on Titan's TF2 servers",
		kind: "Events",
		line: "What is live right now, what starts next and every past event.",
		picture: `${SCENES}/bleachers.webp`,
		title: "Events",
	},
	formatting: {
		alt: "Formatting help for posts on Titan",
		kind: "Help",
		line: "How to format posts, comments, forum threads, bios and articles.",
		picture: `${SCENES}/noticeboard.webp`,
		title: "Formatting help",
	},
	forum: {
		alt: "The Titan forum",
		kind: "Forum",
		line: "Discussions, guides, suggestions and announcements.",
		picture: `${SCENES}/noticeboard.webp`,
		title: "Forum",
	},
	gems: {
		alt: "Titan gems",
		kind: "Gems",
		line: "Buy gems, and swap them for items and Titan+.",
		picture: "/art/challenges/weekly-challenges.webp",
		title: "Gems",
	},
	guilds: {
		alt: "Titan player guilds",
		kind: "Guilds",
		line: "Player guilds ranked by this season's XP and weekly contract points.",
		picture: "/legends/art/bounties.webp",
		title: "Guilds",
	},
	help: {
		alt: "The Titan help center",
		kind: "Help",
		line: "Guides and answers by staff and players, sorted into topics, with a search.",
		picture: `${SCENES}/scout.webp`,
		title: "Help Center",
	},
	history: {
		alt: "Screenshots from the making of Titan",
		kind: "Titan",
		line: "Old versions of the site, the shop and the servers.",
		picture: `${SCENES}/veterans.webp`,
		title: "Titan history",
	},
	items: {
		alt: "The titan.tf item catalog",
		kind: "Items",
		line: "Hats, trails, name tags, chests, trading cards and more, with prices.",
		picture: `${SCENES}/winter-trio.webp`,
		title: "Item Catalog",
	},
	leaderboards: {
		alt: "Titan leaderboards",
		kind: "Leaderboards",
		line: "The top players on Titan's TF2 servers: playtime, seasons, the richest, arcade and more.",
		picture: `${SCENES}/heavy.webp`,
		title: "Leaderboards",
	},
	maps: {
		alt: "Every map on Titan's TF2 servers",
		kind: "Maps",
		line: "Pictures, player ratings, hours played and who is on each map now.",
		picture: "/legends/art/servers.webp",
		title: "Map Database",
	},
	market: {
		alt: "The Titan market",
		kind: "Market",
		line: "Buy from other players, sell what you do not use, or trade item for item.",
		picture: `${SCENES}/bleachers.webp`,
		title: "Market",
	},
	"market/outpost": {
		alt: "The Outpost: TF2's own items on the Titan market",
		kind: "Outpost",
		line: "The board for TF2's own items: list, search and trade them with other players.",
		picture: `${SCENES}/ammo-crate.webp`,
		title: "The Outpost",
	},
	"market/posts": {
		alt: "Trade posts on the Titan market",
		kind: "Market",
		line: "Players say which items they have and what they want for them.",
		picture: `${SCENES}/bleachers.webp`,
		title: "Trade posts",
	},
	privacy: {
		alt: "The Titan privacy policy",
		kind: "Titan",
		line: "What Titan stores about you, why, for how long, and what you can do about it.",
		picture: `${SCENES}/veterans.webp`,
		title: "Privacy policy",
	},
	profiles: {
		alt: "Find any Titan player",
		kind: "Players",
		line: "Find any player by name, SteamID or custom URL, and see who is online now.",
		picture: `${SCENES}/line-up.webp`,
		title: "Profiles",
	},
	raids: {
		alt: "Today's Daily Raid on Titan",
		kind: "Raid",
		line: "One TF2 gamemode gets 2x gems and experience for the day.",
		picture: "/servers/covers/mvm.webp",
		title: "Daily Raid",
	},
	rebirth: {
		alt: "Rebirth on Titan",
		kind: "Progress",
		line: "Start your level over for a permanent career XP boost, a badge and a mark on your level.",
		picture: `${SCENES}/veterans.webp`,
		title: "Rebirth",
	},
	"return-of-the-legends": {
		alt: "Return of the Legends, the 2026 titan.tf update",
		kind: "Update",
		line: "The seven legends, the Titan Launcher, a new Loadout, bounties, all 125 taunts and snow.",
		picture: "/legends/art/winter.webp",
		title: "Return of the Legends",
	},
	rules: {
		alt: "The rules on Titan",
		kind: "Rules",
		line: "The rules on the website, TF2 servers, Discord and Steam group, and how to appeal a ban.",
		picture: "/legends/art/servers.webp",
		title: "Rules",
	},
	"secret-santa": {
		alt: "Titan Secret Santa",
		kind: "Event",
		line: "Put in a gift from your inventory, get matched with another player, open yours on 25 December.",
		picture: `${SCENES}/fireplace.webp`,
		title: "Secret Santa",
	},
	servers: {
		alt: "Titan's Team Fortress 2 servers",
		kind: "Play",
		line: "The live server list with your ping, map and player counts, and parties looking for players.",
		picture: `${SCENES}/line-up.webp`,
		title: "Play",
	},
	"servers/sponsored": {
		alt: "Sponsored community servers on Titan",
		kind: "Servers",
		line: "Crowd-funded community servers: any gamemode, anywhere, fully managed.",
		picture: `${SCENES}/line-up.webp`,
		title: "Sponsored servers",
	},
	shop: {
		alt: "The Titan shop",
		kind: "Shop",
		line: "Name tags, chat and name dyes, battle calls, death cries, taunt reactions and more.",
		picture: `${SCENES}/ammo-crate.webp`,
		title: "Shop",
	},
	sponsorship: {
		alt: "Titan creator sponsorship",
		kind: "Creators",
		line: "Get rewarded for publishing videos about our servers.",
		picture: `${SCENES}/excitement.webp`,
		title: "Creator sponsorship",
	},
	stats: {
		alt: "Titan in numbers",
		kind: "Stats",
		line: "Players, countries, hours played, kills, XP, gems and items, updated daily.",
		picture: `${SCENES}/heavy.webp`,
		title: "Statistics",
	},
	studio: {
		alt: "Titan Studio",
		kind: "Studio",
		line: "Film a merc, build your own TF2 HUD or make Mann vs. Machine missions wave by wave.",
		picture: `${SCENES}/kitchen.webp`,
		title: "Studio",
	},
	supply: {
		alt: "The Titan Supply Store",
		kind: "Supply",
		line: "A daily drop of rare items the shop never sells, and crates with a delivery time.",
		picture: "/art/banners/titan-hq.webp",
		title: "Supply Store",
	},
	thanks: {
		alt: "Thank you for 2026, from Titan",
		kind: "Titan",
		line: "Everyone who came to the 2026 Gathering, together in one 3D group photo.",
		picture: `${SCENES}/winter-trio.webp`,
		title: "Thank you for 2026",
	},
	titles: {
		alt: "Titles on Titan",
		kind: "Titles",
		line: "Titles of the day and weekly region owners: who holds each one and who leads the race.",
		picture: "/legends/art/taunts.webp",
		title: "Titles",
	},
	updates: {
		alt: "Every Titan update in one timeline",
		kind: "Updates",
		line: "Announcements, blog posts, server patch notes, events and promos in one timeline.",
		picture: `${SCENES}/engineer.webp`,
		title: "Updates",
	},
	votes: {
		alt: "The Titan voting board",
		kind: "Votes",
		line: "Community questions with the share of votes for each answer. Vote and earn payouts.",
		picture: `${SCENES}/noticeboard.webp`,
		title: "Voting Board",
	},
	weare: {
		alt: "We are Titan: community screenshots and artwork",
		kind: "Community",
		line: "Screenshots and artwork from the Titan community, 2017 to today.",
		picture: `${SCENES}/line-up.webp`,
		title: "We are Titan",
	},
	workshop: {
		alt: "The Titan workshop",
		kind: "Workshop",
		line: "Items, weapons, maps and missions made by players. Rate them and follow which get in.",
		picture: `${SCENES}/kitchen.webp`,
		title: "Workshop",
	},
	worldmap: {
		alt: "Where Titan's players come from",
		kind: "World map",
		line: "Where Titan's players come from, by country, and the location of every game server.",
		picture: "/legends/art/servers.webp",
		title: "World Map",
	},
} as const satisfies Record<string, SectionCard>;

export type SectionKey = keyof typeof SECTION_CARDS;

const CARDS: Readonly<Record<string, SectionCard>> = SECTION_CARDS;

/** The card at `key`, or null for an unknown key. */
export function sectionCard(key: string): SectionCard | null {
	return Object.hasOwn(CARDS, key) ? (CARDS[key] ?? null) : null;
}

const QUERY_OR_HASH = /[?#].*$/;

/**
 * The key of the section a page path belongs to: the longest key the path
 * equals or starts with followed by "/" ("/leaderboards/playtime" ->
 * "leaderboards"), or null for the home page and pages under no section.
 */
export function sectionOf(path: string): SectionKey | null {
	const parts = path.replace(QUERY_OR_HASH, "").split("/").filter(Boolean);
	for (let n = parts.length; n > 0; n -= 1) {
		const key = parts.slice(0, n).join("/");
		if (Object.hasOwn(CARDS, key)) {
			return key as SectionKey;
		}
	}
	return null;
}

/** The share image of a section for pageMetadata: its card URL, size and alt. */
export function sectionImage(key: SectionKey) {
	return {
		alt: SECTION_CARDS[key].alt,
		height: 630,
		url: `/section-card/${key}`,
		width: 1200,
	};
}

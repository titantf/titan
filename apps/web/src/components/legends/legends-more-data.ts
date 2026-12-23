/**
 * Return of the Legends update page: the "and more" grid (legends-more.tsx),
 * every other new or rebuilt page of the update, in four groups.
 */

/* ------------------------------ and more ---------------------------------- */

export type MoreGroup = "play" | "earn" | "trade" | "community";

/** The groups of the "and more" grid, in the order the page shows them. */
export const MORE_GROUPS: readonly { id: MoreGroup; title: string }[] = [
	{ id: "play", title: "Play" },
	{ id: "earn", title: "Earn and collect" },
	{ id: "trade", title: "Trade and craft" },
	{ id: "community", title: "Community" },
];

export interface MoreTile {
	group: MoreGroup;
	href: string;
	line: string;
	name: string;
}

/**
 * Everything else new or rebuilt in the update, one tile per site page, in
 * groups (MORE_GROUPS). Lines follow each page's own description; every page
 * answered on the site on 12 Dec 2026, and the page hides a tile while its
 * section is held off.
 */
export const MORE: readonly MoreTile[] = [
	{
		group: "play",
		href: "/arcade",
		line: "Titan Farm, The Climb and Fort Fortune, in your browser",
		name: "The Arcade",
	},
	{
		group: "play",
		href: "/arcade/coinflips",
		line: "Wager items 1v1 on red or blue. Provably fair, winner takes the pot",
		name: "Coinflips",
	},
	{
		group: "play",
		href: "/arcade/lottery",
		line: "Spend lucky coins from the servers on tickets, drawn every Sunday",
		name: "Lottery",
	},
	{
		group: "play",
		href: "/arcade/breakthesafe",
		line: "Guess the 4-digit PIN with lucky coins. The opener takes the pot",
		name: "Break the Safe",
	},
	{
		group: "play",
		href: "/arcade/giveaways",
		line: "Host a giveaway from your inventory, or join someone else's",
		name: "Giveaways",
	},
	{
		group: "play",
		href: "/commands",
		line: "Coinflip duels, Rock paper scissors and Towers: !coinbet, !rpsbet, !towers",
		name: "Casino in the game",
	},
	{
		group: "play",
		href: "/raids",
		line: "Bonus gems and experience on one gamemode each day",
		name: "Daily Raid",
	},
	{
		group: "play",
		href: "/servers",
		line: "Hop to a random server, then the next one, on a timer",
		name: "Random server",
	},
	{
		group: "play",
		href: "/maps",
		line: "Every map on the servers with pictures, ratings, hours played and who is on it now",
		name: "Map database",
	},
	{
		group: "play",
		href: "/studio/film",
		line: "Pick a set, a class, a taunt and a look, then render a poster, GIF or clip",
		name: "Easy SFM",
	},
	{
		group: "earn",
		href: "/dailies",
		line: "Finish daily tasks to earn gems",
		name: "Daily tasks",
	},
	{
		group: "earn",
		href: "/contracts",
		line: "Daily and campaign contracts and the Contract market, in one place",
		name: "Contracts",
	},
	{
		group: "earn",
		href: "/rebirth",
		line: "Start your level over for a permanent career XP boost, a badge and a mark on your level",
		name: "Rebirth",
	},
	{
		group: "earn",
		href: "/titles",
		line: "Be the best at something for a day and wear its title the next, here and in game",
		name: "Titles",
	},
	{
		group: "earn",
		href: "/battlepass",
		line: "Every battle pass Titan has run, tier by tier",
		name: "Battle pass",
	},
	{
		group: "earn",
		href: "/collection",
		line: "Your collection book and checklist",
		name: "Collection book",
	},
	{
		group: "earn",
		href: "/drops",
		line: "Drops on the servers, unboxes, crafts and rewards, as players find them",
		name: "Recent drops",
	},
	{
		group: "earn",
		href: "/leaderboards/seasons",
		line: "Monthly seasons with season levels and a top 100",
		name: "Seasons",
	},
	{
		group: "earn",
		href: "/leaderboards/countries",
		line: "Countries and regions against each other, by their players' XP",
		name: "Country leaderboards",
	},
	{
		group: "earn",
		href: "/leaderboards/dodgeball",
		line: "Skill ratings and rocket speeds",
		name: "Dodgeball League",
	},
	{
		group: "trade",
		href: "/market?tab=tf2",
		line: "Trade Titan and TF2 items: say what you have and what you want",
		name: "The Outpost",
	},
	{
		group: "trade",
		href: "/market/orders",
		line: "Your buy orders, the credits they hold, and what you bought and sold",
		name: "Buy orders",
	},
	{
		group: "trade",
		href: "/inventory/cards",
		line: "Collect full sets and craft them into supply crates",
		name: "Trading Cards",
	},
	{
		group: "trade",
		href: "/chemistry",
		line: "Collect 200 copies of an item and craft it in a new rarity",
		name: "Chemistry Sets",
	},
	{
		group: "trade",
		href: "/bank",
		line: "Turn gems into credits, or buy gems",
		name: "Bank",
	},
	{
		group: "trade",
		href: "/bank/history",
		line: "Every change to your XP, credits, gems and lucky coins",
		name: "Your ledger",
	},
	{
		group: "trade",
		href: "/gifts",
		line: "Send Titan Plus passes and gift cards to friends",
		name: "Gift shop",
	},
	{
		group: "community",
		href: "/guilds",
		line: "Start or join a guild: invites, guild posts, an activity log and a leaderboard by your members' XP",
		name: "Guilds",
	},
	{
		group: "community",
		href: "/weare",
		line: "Screenshots and artwork from the Titan community, 2017 to today",
		name: "We are Titan",
	},
	{
		group: "community",
		href: "/chat",
		line: "Talk to players across every server in real time",
		name: "Chat",
	},
	{
		group: "community",
		href: "/servers/parties",
		line: "Find a party and play on the servers together",
		name: "Parties",
	},
	{
		group: "community",
		href: "/events",
		line: "Live, upcoming and past Titan events",
		name: "Events",
	},
	{
		group: "community",
		href: "/calendar",
		line: "Every Titan event on one calendar",
		name: "Calendar",
	},
	{
		group: "community",
		href: "/updates",
		line: "Announcements, blog posts, patch notes and promos in one timeline",
		name: "Updates",
	},
	{
		group: "community",
		href: "/emotes",
		line: "Share new emotes and keep your favourites close",
		name: "Emotes",
	},
	{
		group: "community",
		href: "/worldmap",
		line: "Where Titan's players are, all over the world",
		name: "World map",
	},
	{
		group: "community",
		href: "/workshop",
		line: "Rate player creations and get the best onto the servers",
		name: "The Workshop",
	},
	{
		group: "community",
		href: "/servers/sponsored",
		line: "Fund your own server in any gamemode, fully managed",
		name: "Sponsored servers",
	},
	{
		group: "community",
		href: "/help",
		line: "Guides, FAQ and articles by staff and players",
		name: "Help Center",
	},
];

/* ------------------------------ patch notes ------------------------------- */

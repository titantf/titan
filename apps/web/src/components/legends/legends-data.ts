/**
 * Return of the Legends, the 2026 major update of titan.tf. Copy and data for
 * its update page (components/legends). The legends are the major updates of
 * the old site, by name and year only: nothing here claims what they held.
 *
 * A chapter tells only what players have today, and its `status` chip says
 * whether all of it is in their hands. A feature that is not out has no
 * chapter; trim one by removing it from CHAPTERS (its scene in
 * legends-page.tsx goes too).
 */

export const UPDATE_NAME = "Return of the Legends";
export const UPDATE_SLUG = "return-of-the-legends";

export type LegendGlyph =
	| "sun"
	| "safe"
	| "compass"
	| "ticket"
	| "tent"
	| "fuse"
	| "heart";

export interface Legend {
	glyph: LegendGlyph;
	id: string;
	name: string;
	/** Banner colour: the two teams, taking turns down the hall. */
	team: "red" | "blu";
	year: number;
}

/** The old major updates, oldest first. */
export const LEGENDS: readonly Legend[] = [
	{
		glyph: "sun",
		id: "summer-challenge",
		name: "Summer Challenge",
		team: "red",
		year: 2017,
	},
	{
		glyph: "safe",
		id: "break-the-safe",
		name: "Break the Safe",
		team: "blu",
		year: 2017,
	},
	{
		glyph: "compass",
		id: "grand-quest",
		name: "Grand Contract",
		team: "red",
		year: 2017,
	},
	{
		glyph: "ticket",
		id: "santas-lottery-race",
		name: "Santa's Lottery Race",
		team: "blu",
		year: 2017,
	},
	{
		glyph: "tent",
		id: "killing-camp",
		name: "Killing Camp",
		team: "red",
		year: 2018,
	},
	{
		glyph: "fuse",
		id: "tour-of-destruction",
		name: "Tour of Destruction",
		team: "blu",
		year: 2018,
	},
	{
		glyph: "heart",
		id: "temperature-of-love",
		name: "Temperature of Love",
		team: "red",
		year: 2019,
	},
];

/** live: every player has it. rolling: out, on the servers that run it. */
export type ChapterStatus = "live" | "rolling";

export const STATUS_LABEL: Record<ChapterStatus, string> = {
	live: "Live now",
	rolling: "Rolling out",
};

export type ChapterScene =
	| "launcher"
	| "loadout"
	| "servers"
	| "bounties"
	| "taunts"
	| "winter";

export type ChapterTone = "dusk" | "ember" | "teal" | "frost";

export interface Chapter {
	body: string;
	cta: { href: string; label: string };
	/**
	 * Copy that needs the festive contracts: added to the body and the points
	 * only while the season's API offers them (festive-gate.ts), so nothing
	 * promises a contract that is not there.
	 */
	festive?: { body: string; points: readonly string[] };
	id: ChapterScene;
	kicker: string;
	/** Short label in the sticky chapter bar. */
	nav: string;
	numeral: string;
	points: readonly string[];
	status: ChapterStatus;
	/** One line under the status chip: where players find it today. */
	statusNote: string;
	title: string;
	/** Mood of the whole band (legends.css `.rotl-band--*`). */
	tone: ChapterTone;
	/**
	 * How the status line reads while the site section at `href` is held off
	 * (a switch is off and the page answers 404), so the chip never sends
	 * players to a page that is not there.
	 */
	whileClosed?: { href: string; status: ChapterStatus; statusNote: string };
}

/** The chapter as the page shows it, with its festive copy while it is open. */
export function chapterCopy(chapter: Chapter, festiveOpen: boolean): Chapter {
	const { festive } = chapter;
	if (!(festive && festiveOpen)) {
		return chapter;
	}
	return {
		...chapter,
		body: `${chapter.body} ${festive.body}`,
		points: [...chapter.points, ...festive.points],
	};
}

export const CHAPTERS: readonly Chapter[] = [
	{
		// The Titan Launcher (apps/desktop), on the Downloads page for Windows
		// and Mac (Apple silicon); what it does follows its release notes
		// (apps/desktop/release-notes, 0.2.12 on 19 Dec 2026).
		body: "Joining a Titan server used to start with a wait while the custom content trickled in. The Titan Launcher installs it before you join, so servers load without downloads. Press Play, see your real ping to every server, switch HUDs, keep up with the Feed and Chat, all from one app that updates itself.",
		cta: { href: "/downloads", label: "Get the Titan Launcher" },
		id: "launcher",
		kicker: "Titan Launcher",
		nav: "Launcher",
		numeral: "II",
		points: [
			"Titan's custom content, installed before you join",
			"Play and Stop for TF2 in the sidebar",
			"Your real ping to every server, with signal bars",
			"Installations: every file in your custom folders",
			"HUDs installed, switched and parked in one window",
			"The Feed and Chat, signed in as you",
		],
		status: "live",
		statusNote:
			"Free for Windows and Mac (Apple silicon) on the Downloads page. It updates itself.",
		title: "Skip the loading screen",
		tone: "ember",
	},
	{
		body: "Hats, frames, backdrops, nameplates, banners, name styles and profile effects. They show on your profile, in chat and on every leaderboard you top. Nobody is judging. Everybody is judging.",
		cta: { href: "/loadout?tab=site#look", label: "Open your Loadout" },
		id: "loadout",
		kicker: "Your look",
		nav: "Loadout",
		numeral: "III",
		points: [
			"Seven kinds of cosmetics, all drawn for Titan",
			"Try anything on before you own it",
		],
		status: "live",
		statusNote: "Wear it today from your Loadout.",
		title: "Dress for the job you want",
		tone: "dusk",
	},
	{
		body: "Ping used to be a rumour. Now a server can carry its own ping point, so the list times the trip from your connection instead of guessing from a flag. Closest server, lowest ping, first blood.",
		cta: { href: "/servers", label: "See the servers" },
		id: "servers",
		kicker: "Servers",
		nav: "Servers",
		numeral: "IV",
		points: [
			"Your own ping, timed from your connection",
			"A live globe of where the fights are",
			"Quick join: one button to the best server for you",
			"Favourite servers, saved to your account on the site and in the launcher",
		],
		status: "live",
		statusNote: "On the servers page now.",
		title: "The closest fight wins",
		tone: "teal",
		whileClosed: {
			href: "/servers",
			status: "rolling",
			statusNote: "Built into the server list.",
		},
	},
	{
		// titan-bounty.sp: the board (!bounty), placing (pick a player, then
		// !setbounty, $0.10 to $100,000, held by the server) and the claim (the
		// killer collects every open bounty; suicides and feign deaths never do).
		body: "Someone keeps backstabbing you? Put money on their head. Type !bounty to see every open bounty on the server, press 7, pick the player and name your price with !setbounty. Whoever takes them out collects every open bounty on them. Suicides and Dead Ringer fake deaths do not count.",
		cta: { href: "/servers", label: "Find a server" },
		id: "bounties",
		kicker: "Bounties",
		nav: "Bounties",
		numeral: "V",
		points: [
			"From $0.10 to $100,000 on any other player",
			"The killer collects every open bounty",
			"Suicides and fake deaths never pay",
		],
		status: "live",
		statusNote: "On every Titan server: type !bounty.",
		title: "Put a price on their head",
		tone: "dusk",
		whileClosed: {
			href: "/servers",
			status: "rolling",
			statusNote: "Built into this update's game plugins.",
		},
	},
	{
		body: "The taunt menu now holds every taunt in the game: 125 of them, 26 more than before. Conga into a crit rocket with confidence. The menu builds itself from the item schema, so new taunts show up without anyone typing them in.",
		cta: { href: "/servers", label: "Find a server" },
		id: "taunts",
		kicker: "Taunts",
		nav: "Taunts",
		numeral: "VI",
		points: [
			"125 taunts in one menu",
			"26 new ones",
			"Built from the game's own item schema",
		],
		status: "live",
		statusNote: "On every Titan server: type !taunt.",
		title: "125 ways to say hello",
		tone: "ember",
		whileClosed: {
			href: "/servers",
			status: "rolling",
			statusNote: "Built into this update's game plugins.",
		},
	},
	{
		body: "Snow falls on Titan from 1 December to 15 January. Turn it off with one switch if your laptop fan objects.",
		cta: { href: "/settings/customization", label: "Snow settings" },
		festive: {
			body: "Finish five different festive contracts to earn Santa Hat 2026, a hat that is never sold, so everybody wearing one earned it.",
			points: ["Festive contracts", "Santa Hat 2026 for five different ones"],
		},
		id: "winter",
		kicker: "Season",
		nav: "Winter",
		numeral: "VII",
		points: ["Snow on the site, with an off switch"],
		status: "rolling",
		statusNote: "Snow is falling now.",
		title: "Snow day",
		tone: "frost",
	},
];

/** A note line, or one that needs the festive contracts (shown while open). */
export type NoteLine = string | { festive: string };

export interface NoteGroup {
	items: readonly NoteLine[];
	title: string;
}

/**
 * The update's notes, Valve style: one plain line per change. Only changes
 * that are merged and on the site or in the game files belong here.
 */
export const PATCH_NOTES: readonly NoteGroup[] = [
	{
		items: [
			"Added the Titan Launcher for Windows and Mac: it installs Titan's custom content before you join, lists the live servers and launches TF2",
			"Moved the forum and the statistics onto the new site",
			"Added the Loadout: your look, your presets and every cosmetic you earn in one place",
			"Added seven kinds of cosmetics: hats, frames, backdrops, nameplates, banners, name styles and profile effects",
			// Earned only through festive contracts (apps/server services/flair/season.ts).
			{
				festive:
					"Added Santa Hat 2026, the Christmas 2026 season reward. It can be earned, never bought",
			},
			"Added snow from 1 December to 15 January, with a switch in Settings, Customization. It stays off with reduced motion and the Quiet look",
			"The server list now shows your own ping to every server that has a ping point, timed from your connection",
			"The desktop sidebar now sits centred, and the phone bar has a menu button and Steam sign-in",
			"Comment now sits right next to Like on posts",
			"Added Trading Cards: collect full sets and craft them into supply crates",
			"Added the Arcade with Titan Farm, The Climb, Fort Fortune, Coinflips, Lottery, Break the Safe, Giveaways, Super Jackpot and Chests",
			"Added the Advent Calendar, Secret Santa and the Supply Store",
			"Added Daily tasks, the Daily Raid, Contracts on the web, Titles and Easy SFM",
			"Added the Map database, Recent drops, the Collection book and the Bank",
			"Added your ledger: every change to your XP, credits, gems and lucky coins",
			"Titan Plus can now be paid by card",
			"Added Parties, Chat across every server, Trade posts, monthly Seasons, Country leaderboards and the Dodgeball League",
			// Shipped after the 15 Dec launch (closed with live proof on titantf/titan).
			"Added Rebirth: start your level over for a permanent career XP boost, a badge and a mark on your level",
			"Added Guilds: create or join one, invite friends, post to your guild and climb the guild leaderboard",
			"The home feed now has For You, Trending, Recent and Guild tabs, and you can post to your guild from home",
			"Added photo uploads on posts; paste a picture into the editor to upload it",
			"Replies now show under each comment with a thread line",
			"You can now follow other players, and profiles show when someone is online",
			"Added We are Titan: screenshots and artwork from the Titan community, 2017 to today",
			"Seasons and leaderboards now open with a top-three podium",
			"Settings now has a search box, and sliders for volume and other percentages",
			"Added the Navy and Classic Titan themes",
			"Music and sounds on item tiles and pages now have a play button",
			"Favourite servers are now saved to your account, on the site and in the launcher",
			"Titan Desktop is now the Titan Launcher, with a Play button, Installations, a HUDs page, the Feed, Chat and your real ping to every server",
		],
		title: "Website",
	},
	{
		items: [
			"The taunt menu now lists all 125 taunts in the game, 26 more than before",
			"The taunt list is now generated from the item schema, so new taunts are not typed in by hand",
			"Added bounties: !bounty shows the open bounties, !setbounty puts $0.10 to $100,000 on another player, and the killer collects every open bounty on them",
			"Suicides and Dead Ringer fake deaths never claim a bounty",
			"Exotic odds in Supply Fragments rose from 0.09% to 0.45% a roll",
			"Fixed several battle cries that did not play",
			"Retired the old Novus Mann vs. Machine servers",
			// Shipped after the 15 Dec launch.
			"Rebirth now shows in game: on your level, XP messages, the target HUD, your chat tag and level-ups",
			"Multi-Mod: TF2Ware Ultimate replaces the old TF2Ware, plus Gun Game and 23 workshop maps",
			"Mann vs. Machine now plays Machine Attacks maps in its rotation",
		],
		title: "Game servers",
	},
	{
		items: [
			"Updated the site's framework and API server with security fixes",
			"Closed the old database to the internet and turned off outdated encryption on the old servers",
			"Removed old access keys from the site's code",
		],
		title: "Security",
	},
];

/** The notes as the page shows them: festive lines only while those are open. */
export const patchNotes = (
	festiveOpen: boolean
): { items: string[]; title: string }[] =>
	PATCH_NOTES.map((group) => ({
		items: group.items.flatMap((line) => {
			if (typeof line === "string") {
				return [line];
			}
			return festiveOpen ? [line.festive] : [];
		}),
		title: group.title,
	}));

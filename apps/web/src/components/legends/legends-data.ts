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
		name: "Grand Quest",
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

export type ChapterScene = "loadout" | "servers" | "taunts" | "winter";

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
		body: "Hats, frames, backdrops, nameplates, banners, name styles and profile effects. They show on your profile, in chat and on every leaderboard you top. Tap a hat to try it on. Nobody is judging. Everybody is judging.",
		cta: { href: "/loadout#look", label: "Open your Loadout" },
		id: "loadout",
		kicker: "Your look",
		nav: "Loadout",
		numeral: "II",
		points: [
			"Seven kinds of cosmetics, all drawn for titan",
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
		numeral: "III",
		points: [
			"Your own ping, timed from your connection",
			"A live globe of where the fights are",
			"Quick join: one button to the best server for you",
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
		body: "The taunt menu now holds every taunt in the game: 125 of them, 26 more than before. Conga into a crit rocket with confidence. The menu builds itself from the item schema, so new taunts show up without anyone typing them in.",
		cta: { href: "/servers", label: "Find a server" },
		id: "taunts",
		kicker: "Taunts",
		nav: "Taunts",
		numeral: "IV",
		points: [
			"125 taunts in one menu",
			"26 new ones",
			"Built from the game's own item schema",
		],
		status: "rolling",
		statusNote: "Type !taunt on a server that runs this update.",
		title: "125 ways to say hello",
		tone: "ember",
		whileClosed: {
			href: "/servers",
			status: "rolling",
			statusNote: "Built into this update's game plugins.",
		},
	},
	{
		body: "Snow falls on titan from 1 December to 15 January. Turn it off with one switch if your laptop fan objects.",
		cta: { href: "/settings", label: "Snow settings" },
		festive: {
			body: "Finish five different festive contracts to earn Santa Hat 2026, a hat that is never sold, so everybody wearing one earned it.",
			points: ["Festive contracts", "Santa Hat 2026 for five different ones"],
		},
		id: "winter",
		kicker: "Season",
		nav: "Winter",
		numeral: "V",
		points: ["Snow on the site, with an off switch"],
		status: "rolling",
		statusNote: "Snow is falling now.",
		title: "Snow day",
		tone: "frost",
	},
];

/* ------------------------------ patch notes ------------------------------- */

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
			"Added the Loadout: profile cosmetics and the Wardrobe in one place",
			"Added seven kinds of cosmetics: hats, frames, backdrops, nameplates, banners, name styles and profile effects",
			// Earned only through festive contracts (apps/server services/flair/season.ts).
			{
				festive:
					"Added Santa Hat 2026, the Christmas 2026 season reward. It can be earned, never bought",
			},
			"Added snow from 1 December to 15 January, with a switch in Settings, Look & Feel. It stays off with reduced motion and the Quiet look",
			"The server list now shows your own ping to every server that has a ping point, timed from your connection",
			"The desktop sidebar now sits centred, and the phone bar has a menu button and Steam sign-in",
			"Comment now sits right next to Like on posts",
		],
		title: "Website",
	},
	{
		items: [
			"The taunt menu now lists all 125 taunts in the game, 26 more than before",
			"The taunt list is now generated from the item schema, so new taunts are not typed in by hand",
			"Exotic odds in Supply Fragments rose from 0.09% to 0.45% a roll",
			"Fixed several battle cries that did not play",
			"Retired the old Novus Mann vs. Machine servers",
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

/* --------------------------------- hall ----------------------------------- */

/** The hall: which banners are up, and what the final one says. */
export function raise(
	raised: ReadonlySet<string>,
	id: string
): ReadonlySet<string> {
	if (raised.has(id) || !LEGENDS.some((l) => l.id === id)) {
		return raised;
	}
	const next = new Set(raised);
	next.add(id);
	return next;
}

export function raiseAll(): ReadonlySet<string> {
	return new Set(LEGENDS.map((l) => l.id));
}

export function allRaised(raised: ReadonlySet<string>): boolean {
	return LEGENDS.every((l) => raised.has(l.id));
}

export function hallStatus(raised: ReadonlySet<string>): string {
	const up = LEGENDS.filter((l) => raised.has(l.id)).length;
	if (up === LEGENDS.length) {
		return "Every legend is home.";
	}
	if (up === 0) {
		return "Seven banners wait in the dark. Raise them.";
	}
	return `${up} of ${LEGENDS.length} banners raised.`;
}

/**
 * SourceMod admin flags in plain words, for the team page. A staff role is
 * stored as flag letters plus an immunity number ("abcfjkot:80"); owners know
 * the letters, everybody else needs the words.
 *
 * Letters are SourceMod's standard admin flags. On Titan three of the custom
 * ones have a fixed meaning (docs/ops/staff-commands.md, docs/staff-roles.md):
 * `o` makes a moderator, `b` an admin and `z` an owner on the website, and
 * `r` + `t` are what Titan Plus subscribers get in game.
 */

const FLAG_WORDS: Record<string, string> = {
	a: "Reserved slot",
	b: "Admin commands",
	c: "Kick players",
	d: "Ban players",
	e: "Unban players",
	f: "Slay and slap players",
	g: "Change the map",
	h: "Change server settings",
	i: "Run config files",
	j: "Admin chat",
	k: "Start votes",
	l: "Set the server password",
	m: "RCON",
	n: "Cheat commands",
	o: "Moderator commands",
	p: "Custom flag 2",
	q: "Custom flag 3",
	r: "Titan Plus perks",
	s: "Custom flag 5",
	t: "Titan Plus commands",
	z: "Everything (root)",
};

const LETTER_RE = /^[a-z]$/u;
const IMMUNITY_RE = /^\d{1,3}$/u;

export interface StaffFlags {
	/** What each known letter allows, in the order the letters were written. */
	allows: { label: string; letter: string }[];
	/** The number after the colon (0 to 100); null when there is none. */
	immunity: number | null;
	/** Letters, lower case, duplicates removed. */
	letters: string;
	/** The root flag `z`: every command, whatever else is listed. */
	root: boolean;
	/** Letters SourceMod does not define (u to y). */
	unknown: string[];
}

/** "abc:80" → letters, plain words and immunity. Tolerates spaces and upper case. */
export function parseStaffFlags(raw: string | null | undefined): StaffFlags {
	const [lettersPart = "", immunityPart = ""] = (raw ?? "").trim().split(":");
	const letters = [...new Set(lettersPart.toLowerCase())].filter((l) =>
		LETTER_RE.test(l)
	);
	const immunityText = immunityPart.trim();
	const immunity = IMMUNITY_RE.test(immunityText)
		? Math.min(100, Number(immunityText))
		: null;
	return {
		allows: letters.flatMap((letter) => {
			const label = FLAG_WORDS[letter];
			return label ? [{ label, letter }] : [];
		}),
		immunity: immunity && immunity > 0 ? immunity : null,
		letters: letters.join(""),
		root: letters.includes("z"),
		unknown: letters.filter((letter) => !FLAG_WORDS[letter]),
	};
}

const lowerFirst = (text: string) =>
	// "RCON" and "Titan Plus" keep their capitals.
	text.startsWith("RCON") || text.startsWith("Titan")
		? text
		: text.charAt(0).toLowerCase() + text.slice(1);

/**
 * One sentence for a row: "Kick players, ban players, start votes." Root
 * reads "Everything on the game servers." and no flags "No game server rights."
 */
export function staffFlagsSummary(raw: string | null | undefined): string {
	const flags = parseStaffFlags(raw);
	if (flags.root) {
		return "Everything on the game servers.";
	}
	if (flags.allows.length === 0) {
		return "No game server rights.";
	}
	const words = flags.allows.map((a, i) =>
		i === 0 ? a.label : lowerFirst(a.label)
	);
	return `${words.join(", ")}.`;
}

/**
 * Immunity in plain words: who can target whom on the game servers.
 * Null when the flags carry no immunity.
 */
export function immunitySummary(raw: string | null | undefined): string | null {
	const { immunity } = parseStaffFlags(raw);
	return immunity === null
		? null
		: `Immunity ${immunity}: staff with a lower number cannot kick or ban them.`;
}

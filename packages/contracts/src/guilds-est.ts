// A guild's "Est." line: the month and year it was created on Titan. One
// place for the words, so the site, the docs and any later bot agree. Dates
// are read in UTC: server and browser draw the same text.

const MONTHS = [
	"January",
	"February",
	"March",
	"April",
	"May",
	"June",
	"July",
	"August",
	"September",
	"October",
	"November",
	"December",
] as const;

/** No guild can be older than TF2 (released 10 October 2007); an older date is a missing one. */
const EARLIEST_MS = Date.UTC(2007, 9, 10);

export interface GuildEst {
	/** The whole day, for a tooltip: "Established 2 December 2026". */
	full: string;
	/** The ISO date for a `<time>` element. */
	iso: string;
	/** "Est. Dec 2026" */
	label: string;
	/** "Dec 2026", where a column head already says "Est." */
	short: string;
}

/**
 * The "Est." line of a guild from its creation date, or null when the date
 * is missing or cannot be right (unparsable, before TF2, or in the future
 * by more than a day of clock drift).
 */
export function guildEst(
	createdAt: Date | number | string | null | undefined,
	nowMs: number = Date.now()
): GuildEst | null {
	if (createdAt === null || createdAt === undefined || createdAt === "") {
		return null;
	}
	const date = new Date(createdAt);
	const ms = date.getTime();
	if (!(ms >= EARLIEST_MS && ms <= nowMs + 86_400_000)) {
		return null;
	}
	const month = MONTHS[date.getUTCMonth()] ?? "";
	const year = date.getUTCFullYear();
	const short = `${month.slice(0, 3)} ${year}`;
	return {
		full: `Established ${date.getUTCDate()} ${month} ${year}`,
		iso: date.toISOString(),
		label: `Est. ${short}`,
		short,
	};
}

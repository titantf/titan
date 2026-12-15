// Birthday hats: one avatar hat a year, given on the player's birthday and
// kept for good. Every year has its own drawing (web components/flair/
// hats-birthday.tsx), so a player who has been around for a few birthdays
// owns a little collection. Never sold, never traded.
//
// Who gets which hat: the hat of the year the birthday falls in, in the
// player's own time zone (the same rule the birthday badge uses). The server
// gives it (apps/server/src/services/flair/birthday.ts); nothing else writes a
// birthday unlock.
//
// Every year needs its own hat: `birthdayHatFor` returns null for a year
// without one, and nobody gets a hat that year. From 1 December (UTC) the
// contracts test "a hat for this year and, from 1 December, next year"
// (./flair-birthday.test.ts) fails until next year's hat is added here and
// drawn (web components/flair/hats-birthday.tsx, flair-birthday.css), so the
// team gets a red check a month ahead.
import type { FlairItem } from "./flair-item";

interface BirthdayHat {
	/** Moving parts (confetti, a flame, streamers): played like other flair. */
	animated: boolean;
	blurb: string;
	name: string;
	year: number;
}

const HATS: readonly BirthdayHat[] = [
	{
		animated: true,
		blurb:
			"A pink cone with gold stripes and confetti that keeps falling. The 2026 birthday hat.",
		name: "Confetti Cone",
		year: 2026,
	},
	{
		animated: true,
		blurb:
			"A teal polka-dot cone with a lit birthday candle on the tip. Make a wish. The 2027 birthday hat.",
		name: "Candle Cone",
		year: 2027,
	},
	{
		animated: true,
		blurb:
			"A violet cone with a zigzag band and streamers bursting out of the top. The 2028 birthday hat.",
		name: "Streamer Cone",
		year: 2028,
	},
	{
		animated: true,
		blurb:
			"A midnight cone full of gold stars, with a star on top that twinkles. The 2029 birthday hat.",
		name: "Starlight Cone",
		year: 2029,
	},
	{
		animated: false,
		blurb:
			"A cream cone with pink icing dripping off the brim, sprinkles and a cherry. The 2030 birthday hat.",
		name: "Frosted Cone",
		year: 2030,
	},
];

/** Catalogue id of a year's birthday hat. */
export const birthdayHatId = (year: number) => `hat-birthday-${year}`;

/** Birthday hats as flair items, oldest first (spread into FLAIR). */
export const BIRTHDAY_FLAIR: readonly FlairItem[] = HATS.map(
	(h): FlairItem => ({
		animated: h.animated,
		birthday: h.year,
		blurb: h.blurb,
		id: birthdayHatId(h.year),
		kind: "hat",
		name: `${h.name} (${h.year})`,
		quality: "Mythic",
		source: { kind: "birthday", year: h.year },
	})
);

/** The hat given for a birthday in `year`, or null when that year has none yet. */
export const birthdayHatFor = (year: number): string | null =>
	HATS.some((h) => h.year === year) ? birthdayHatId(year) : null;

/** The name of a year's birthday hat without the year ("Confetti Cone"), or null. */
export const birthdayHatName = (year: number): string | null =>
	HATS.find((h) => h.year === year)?.name ?? null;

/** Years that have a hat, oldest first. */
export const BIRTHDAY_HAT_YEARS: readonly number[] = HATS.map((h) => h.year);

/**
 * Years that must have a hat at `now`: this year, and from 1 December (UTC)
 * next year as well, a month before UTC+14 starts it.
 */
export const birthdayHatYearsNeeded = (now: number): number[] => {
	const date = new Date(now);
	const year = date.getUTCFullYear();
	return date.getUTCMonth() === 11 ? [year, year + 1] : [year];
};

/**
 * Whether a birthday hat the player doesn't own shows in pickers at `now`:
 * past and current years only, so next year's drawing stays a surprise. The
 * year is read in UTC+14, the first time zone to start a new year. Any other
 * item: always. Lists use flairListedFor (./flair-listing), which adds the
 * season rule and the items the player owns.
 */
export const flairListed = (
	item: Pick<FlairItem, "birthday">,
	now: number
): boolean =>
	item.birthday === undefined ||
	item.birthday <= new Date(now + 14 * 3_600_000).getUTCFullYear();

/** One line on how a birthday hat is earned. */
export const birthdayHatText = (year: number) =>
	`Given on your birthday in ${year}. Set your birthday in Settings so we know when.`;

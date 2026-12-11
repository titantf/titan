/**
 * Which art a crate opening wears. Pure, so it is unit tested
 * (components/seasons/season-theme.test.ts).
 */

export type CrateArtId = "xmas";

/** A crate named for the season. */
const FESTIVE = /\b(?:christmas|xmas|holiday|winter|festive|advent|yule)\b/iu;
/** A crate named for another time of year keeps its own look. */
const OTHER_SEASON =
	/\b(?:halloween|spooky|scream|summer|spring|easter|valentine'?s?)\b/iu;

/**
 * "xmas" for a Christmas, Holiday or Winter crate, any time of year. While
 * the holidays are on (`holiday`), every crate that is not named for another
 * season comes gift wrapped too. Null otherwise: the stage draws its own crate.
 */
export function crateArt(
	name: string | null | undefined,
	{ holiday = false }: { holiday?: boolean } = {}
): CrateArtId | null {
	const n = name ?? "";
	if (FESTIVE.test(n)) {
		return "xmas";
	}
	if (holiday && !OTHER_SEASON.test(n)) {
		return "xmas";
	}
	return null;
}

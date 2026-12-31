// The year tag of a submission (exactly one per post) and what it means for
// the wall. The wall sorts and filters by one date per picture, so a post
// always gets a date inside its tagged year.
import type { SubmissionRow } from "./submissions";
import { steamShotTime } from "./submissions-picture";

type Dated = Pick<
	SubmissionRow,
	"createdAt" | "fileName" | "galleryKey" | "takenAt" | "year"
>;

/** The tag; a row from before the tag has the year of its `takenAt`. */
export const yearOfRow = (row: Pick<Dated, "takenAt" | "year">): number =>
	row.year ?? row.takenAt.getUTCFullYear();

/**
 * The date the wall sorts a post of `year` by: when it was taken (Steam's
 * file name) or sent in, if that was in this year. Else only the year is
 * known: its last moment, with `year` set so that the site shows no day. A
 * year can be picked hours before it starts in UTC: then it is its first.
 */
export function wallDate(
	row: Pick<Dated, "createdAt" | "takenAt">,
	year: number,
	now = new Date()
): { takenAt: Date; year?: number } {
	for (const date of [row.takenAt, row.createdAt]) {
		if (date.getUTCFullYear() === year) {
			return { takenAt: date };
		}
	}
	const start = Date.UTC(year, 0, 1);
	const end = Date.UTC(year + 1, 0, 1) - 1000;
	const time = Math.max(start, Math.min(end, now.getTime()));
	return { takenAt: new Date(time), year };
}

/**
 * The file name the wall shows to everyone: Steam's own name (it carries the
 * time it was taken) while that is in the tagged year, else the picture's
 * key. Any other name a player gave the file stays with staff.
 */
export const wallFileName = (
	row: Pick<Dated, "fileName" | "galleryKey">,
	year: number
): string =>
	row.fileName && steamShotTime(row.fileName)?.getUTCFullYear() === year
		? row.fileName
		: `${row.galleryKey}.webp`;

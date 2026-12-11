/**
 * The maths of the picture wall (pure; unit-tested, no React): the shape of
 * each tile, titles and dates read from file names, ordering and grouping.
 */
import type {
	GalleryImage,
	GalleryOrder,
	GallerySetId,
	GalleryWidth,
} from "./types";

/**
 * The wall is a grid whose row height is one sixth of a column, so a tile
 * that spans `rows` rows has the shape 6 : rows (4 rows = 3:2, 6 = square).
 */
export const UNITS_PER_COLUMN = 6;

export interface TileShape {
	cols: 1 | 2;
	rows: number;
}

const clamp = (n: number, min: number, max: number) =>
	Math.min(max, Math.max(min, n));

/** Small stable hash of a string (no bitwise maths, same on server and browser). */
export function hashOf(text: string): number {
	let hash = 7;
	for (const char of text) {
		hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 2_147_483_647;
	}
	return hash;
}

/** The shape closest to the picture's own: nothing important is cut off. */
function naturalShape(ratio: number): TileShape {
	if (ratio >= 2.6) {
		return {
			cols: 2,
			rows: clamp(Math.round((2 * UNITS_PER_COLUMN) / ratio), 2, 6),
		};
	}
	return { cols: 1, rows: clamp(Math.round(UNITS_PER_COLUMN / ratio), 2, 12) };
}

/**
 * Shapes for a 16:9 screenshot, out of 20: mostly 3:2, some other crops and
 * one large tile. With this mix the grid leaves under 1% of the wall empty
 * (simulated for 2 to 5 columns).
 */
const VARIED: TileShape[] = (
	[
		[1, { cols: 2, rows: 7 }],
		[9, { cols: 1, rows: 4 }],
		[3, { cols: 1, rows: 3 }],
		[4, { cols: 1, rows: 5 }],
		[2, { cols: 1, rows: 6 }],
		[1, { cols: 1, rows: 8 }],
	] as const
).flatMap(([count, shape]) => Array.from({ length: count }, () => shape));

/**
 * The shape of a picture's tile. Almost every game screenshot is 16:9, and a
 * wall of equal tiles is a table, not a masonry: with `varied` those get one
 * of a few crops, picked by the picture's id (so it never changes), and now
 * and then a large tile two columns wide. Other shapes keep their own.
 */
export function tileShape(image: GalleryImage, varied: boolean): TileShape {
	const ratio = image.width / Math.max(image.height, 1);
	if (varied && ratio > 1.6 && ratio < 1.9) {
		return VARIED[hashOf(image.id) % VARIED.length] ?? { cols: 1, rows: 4 };
	}
	return naturalShape(ratio);
}

const STEAM_NAME =
	/(?:^|_)(?<year>\d{4})(?<month>\d{2})(?<day>\d{2})(?<hour>\d{2})(?<minute>\d{2})(?<second>\d{2})_\d+\.\w+$/u;
const EXTENSION = /\.\w+$/u;
const NUMBER_PREFIX = /^(?:\d+(?:\.\d+)?_)+/u;
const COPY_MARK = /\s*\(\d+\)$/u;
const FRAME_MARK = /0{4,}$/u;
const SEPARATORS = /[_-]+/gu;
const CAMEL = /(?<lower>[a-z])(?<upper>[A-Z])/gu;
const SPACES = /\s+/gu;
const WORD = /[A-Za-z]{2,}/gu;
/** Upload ids: 22 letters and digits in mixed case, or a long hex string. */
const UPLOAD_ID =
	/^(?=.*[a-z])(?=.*[A-Z])[A-Za-z0-9_-]{22}$|^[0-9A-Fa-f]{30,}$/u;
/** One token of letters and digits mixed ("9287wrfh"). */
const MIXED_TOKEN = /^(?=.*\d)(?=.*[A-Za-z])[A-Za-z0-9]+$/u;
/** A capitalised word inside a name ("MovieNight2"): somebody named it. */
const CAPITAL_WORD = /[A-Z][a-z]{2,}/u;
const NO_TITLE = new Set(["download", "image", "screenshot", "unknown"]);

/**
 * When a Steam screenshot was taken, read from its name
 * (`20210121193411_1.jpg`). It is the player's own clock, without a time
 * zone, so it is returned as that wall-clock time in UTC and must be printed
 * with `timeZone: "UTC"`. Null for every other name.
 */
export function steamTakenAt(name: string): Date | null {
	const match = STEAM_NAME.exec(name);
	if (!match) {
		return null;
	}
	const [year, month, day, hour, minute, second] = match
		.slice(1)
		.map((part) => Number(part));
	const time = Date.UTC(
		year ?? 0,
		(month ?? 1) - 1,
		day ?? 1,
		hour ?? 0,
		minute ?? 0,
		second ?? 0
	);
	return Number.isNaN(time) || (year ?? 0) < 2007 ? null : new Date(time);
}

/** The moment a picture is sorted by: taken (Steam name), else its file date. */
export const sortTime = (image: GalleryImage): number =>
	steamTakenAt(image.name)?.getTime() ?? Date.parse(image.date);

/**
 * A title from the file name, when the name is a real one ("Movie Night",
 * "1000 vs 1000"). Screenshot numbers, upload ids and "image.png" give null.
 */
export function titleOf(name: string): string | null {
	if (steamTakenAt(name)) {
		return null;
	}
	const base = name
		.replace(EXTENSION, "")
		.replace(NUMBER_PREFIX, "")
		.replace(COPY_MARK, "")
		.replace(FRAME_MARK, "");
	if (
		UPLOAD_ID.test(base) ||
		(MIXED_TOKEN.test(base) && !CAPITAL_WORD.test(base))
	) {
		return null;
	}
	const title = base
		.replace(SEPARATORS, " ")
		.replace(CAMEL, "$1 $2")
		.replace(SPACES, " ")
		.trim();
	const words = title.match(WORD) ?? [];
	const named = words.some((word) => !NO_TITLE.has(word.toLowerCase()));
	return named ? title : null;
}

const DATE_TIME = new Intl.DateTimeFormat("en-US", {
	day: "numeric",
	hour: "numeric",
	minute: "2-digit",
	month: "short",
	timeZone: "UTC",
	year: "numeric",
});
const DATE_ONLY = new Intl.DateTimeFormat("en-US", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
	year: "numeric",
});
const MONTH_LABEL = new Intl.DateTimeFormat("en-US", {
	month: "long",
	timeZone: "UTC",
	year: "numeric",
});
const MONTH_ONLY = new Intl.DateTimeFormat("en-US", {
	month: "long",
	timeZone: "UTC",
});

/**
 * "Taken Jan 21, 2021, 7:34 PM" for a Steam screenshot (the player's own
 * clock). Other pictures only have the date they were added to the old site.
 */
export function whenLabel(image: GalleryImage): string {
	const taken = steamTakenAt(image.name);
	return taken
		? `Taken ${DATE_TIME.format(taken)}`
		: `Added ${DATE_ONLY.format(new Date(image.date))}`;
}

/** Accessible name of a tile: the title if it has one, and when. */
export function describe(image: GalleryImage): string {
	const title = titleOf(image.name);
	return title ? `${title}. ${whenLabel(image)}` : whenLabel(image);
}

export const yearOf = (image: GalleryImage): string =>
	new Date(sortTime(image)).getUTCFullYear().toString();

const PRIME = 2_147_483_647;

/** a * b mod PRIME without leaving the range of exact integers. */
function mulmod(a: number, b: number): number {
	const high = Math.floor(b / 65_536);
	const low = b % 65_536;
	return (((a * high) % PRIME) * 65_536 + a * low) % PRIME;
}

/**
 * Place of a picture in the shuffle of `seed`. The square mixes the order
 * well: ids that hash next to each other land far apart, and every seed
 * gives another wall.
 */
function shuffleKey(id: string, seed: number): number {
	const mixed =
		(mulmod(hashOf(id), 48_271) + (seed % 100_000) * 69_621 + 1) % PRIME;
	return mulmod(mixed, mixed);
}

/**
 * Pictures in the asked order. "shuffle" is a stable shuffle by `seed`: the
 * same seed gives the same wall on the server and in the browser.
 */
export function orderImages(
	images: GalleryImage[],
	order: GalleryOrder,
	seed = 1
): GalleryImage[] {
	if (order === "shuffle") {
		return images.toSorted(
			(a, b) =>
				shuffleKey(a.id, seed) - shuffleKey(b.id, seed) ||
				a.id.localeCompare(b.id)
		);
	}
	const direction = order === "newest" ? -1 : 1;
	return images.toSorted(
		(a, b) =>
			(sortTime(a) - sortTime(b)) * direction || a.id.localeCompare(b.id)
	);
}

export interface MonthGroup {
	images: GalleryImage[];
	/** "2021-01", the month of the first picture of the group. */
	key: string;
	/** "January 2021", or "February to April 2022" for merged quiet months. */
	label: string;
}

/** A month with fewer pictures than this shares its section with the next. */
export const MIN_GROUP = 12;

const monthOf = (image: GalleryImage) =>
	new Date(sortTime(image)).toISOString().slice(0, 7);

/** "January 2021", "February to April 2022", "November 2021 to January 2022". */
function spanLabel(images: GalleryImage[]): string {
	const times = images.map(sortTime);
	const first = new Date(Math.min(...times));
	const last = new Date(Math.max(...times));
	const to = MONTH_LABEL.format(last);
	if (first.toISOString().slice(0, 7) === last.toISOString().slice(0, 7)) {
		return to;
	}
	const sameYear = first.getUTCFullYear() === last.getUTCFullYear();
	return `${(sameYear ? MONTH_ONLY : MONTH_LABEL).format(first)} to ${to}`;
}

/**
 * Sections of the wall in date order (input already ordered): one per month,
 * except that quiet months are merged with the following ones until a
 * section holds `minSize` pictures. Three pictures alone do not make a wall.
 */
export function groupByMonth(
	images: GalleryImage[],
	minSize = MIN_GROUP
): MonthGroup[] {
	const groups: GalleryImage[][] = [];
	for (const image of images) {
		const last = groups.at(-1);
		const lastImage = last?.at(-1);
		if (
			last &&
			lastImage &&
			(last.length < minSize || monthOf(lastImage) === monthOf(image))
		) {
			last.push(image);
		} else {
			groups.push([image]);
		}
	}
	// A short tail joins the section before it.
	const tail = groups.at(-1);
	const before = groups.at(-2);
	if (tail && before && tail.length < minSize) {
		before.push(...tail);
		groups.pop();
	}
	return groups.map((group) => ({
		images: group,
		key: group[0] ? monthOf(group[0]) : "",
		label: spanLabel(group),
	}));
}

/** Address of one stored version: `<base>/<set>/<width>/<id>.webp`. */
export const imageSrc = (
	base: string,
	set: GallerySetId,
	id: string,
	width: GalleryWidth
): string => `${base}/${set}/${width}/${id}.webp`;

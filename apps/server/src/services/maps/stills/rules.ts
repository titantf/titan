// Map stills (titantf/titan#969), ported from Renown's tools/map-stills.ts and
// map-stills-picks.ts: the pure rules. Which map names the backfill looks up,
// what a pick in ./picks.ts asks for, which screenshot wins, how a TF2 Wiki
// map page names its map and picture, and which shot becomes the cover. No
// network and no database here (rules.test.ts).

import {
	coverRank,
	isMenuPicture,
	pickCover,
} from "@hype/contracts/maps-cover";

/** Widest still kept: the Workshop screenshots' own 2560 px. */
export const STILL_WIDTH = 2560;
/** Narrowest Workshop screenshot taken: a laptop screen's width. */
export const MIN_WORKSHOP_WIDTH = 1280;
/** Narrowest TF2 Wiki picture taken: Upward and Thunder Mountain are 1000 wide. */
export const MIN_WIKI_WIDTH = 1000;
/** A screen-shaped view, from 16:10 to 21:9 (Workshop screenshots). */
export const MIN_ASPECT = 1.55;
export const MAX_ASPECT = 2.4;
/** The Wiki also has 4:3 pictures of the older maps. */
export const MIN_WIKI_ASPECT = 1.3;

/** The part of a picture that is kept, in its own pixels. */
export interface Crop {
	height: number;
	left: number;
	top: number;
	width: number;
}

/** What an entry of ./picks.ts asks for. */
export type StillPick =
	/** The widest screen-shaped Workshop screenshot, else the Wiki picture. */
	| { kind: "auto" }
	/** That screenshot of the map's Workshop page (1 is the first). */
	| { kind: "shot"; shot: number }
	/** That Workshop item (and screenshot, or the widest one). */
	| { id: string; kind: "workshop"; shot: number | null }
	/** The title picture of the map's Workshop item: its page has no screenshot. */
	| { kind: "preview" }
	/** A file of the TF2 Wiki, by its file name. */
	| { file: string; kind: "wiki" }
	/** A screenshot of the map's GameBanana page, by its file name. */
	| { crop?: Crop; file: string; kind: "gamebanana"; mod: string }
	/** The repo's own in-game capture (CAPTURES_DIR/<map>.webp, #803). */
	| { kind: "capture" }
	/** No scraped picture: every source shows a logo, text or the wrong map. */
	| { kind: "skip" };

/** One value of ./picks.ts; a list saves each picture, the first as cover. */
export type PickValue = number | string | readonly string[];

const PICTURE_FILE = /\.(jpe?g|png)$/i;
const WORKSHOP_PICK = /^workshop:(\d{1,20})(?:#(\d{1,3}))?$/u;
const GAMEBANANA_PICK =
	/^gamebanana:(\d{1,12})#([0-9a-z]+\.(?:jpe?g|png))(?:@([1-9]\d{0,4})x([1-9]\d{0,4})\+(\d{1,5})\+(\d{1,5}))?$/iu;
/** A BSP name (`MAP_NAME_RE` of @hype/contracts/maps-limits). */
const MAP_NAME = /^\w[\w.!-]{0,127}$/u;
/** `workshop/<name>.ugc<id>`, as servers name a Workshop map. */
const WORKSHOP_MAP = /^workshop\/([^/]+?)(?:\.ugc(\d{1,20}))?$/u;
const WORKSHOP_ID = /^\d{1,20}$/u;
/** One trailing version token: `_b1`, `_rc6`, `_v2`, `_final`, `_fix`, `_3`. */
const VERSION_TAIL =
	/_(?:(?:a|b|rc|v|beta|alpha|final|fix|f|test|pro)\d*[a-z]?|\d+)$/u;
const MAX_VERSION_TAILS = 3;
const COMMENT = /\/\/.*$/u;
const SPACE = /\s+/u;

/** Reads one value of ./picks.ts (undefined: no entry). */
export function parsePick(
	mapName: string,
	value: number | string | undefined
): StillPick {
	if (value === undefined) {
		return { kind: "auto" };
	}
	if (typeof value === "number") {
		if (!Number.isInteger(value) || value < 1) {
			throw new Error(`${mapName}: a screenshot number starts at 1`);
		}
		return { kind: "shot", shot: value };
	}
	if (value === "skip") {
		return { kind: "skip" };
	}
	if (value === "capture") {
		return { kind: "capture" };
	}
	if (value === "preview") {
		return { kind: "preview" };
	}
	const workshop = WORKSHOP_PICK.exec(value);
	if (workshop) {
		const shot = workshop[2] ? Number(workshop[2]) : null;
		if (shot === 0) {
			throw new Error(`${mapName}: a screenshot number starts at 1`);
		}
		return { id: workshop[1] ?? "", kind: "workshop", shot };
	}
	const gamebanana = GAMEBANANA_PICK.exec(value);
	if (gamebanana) {
		const [, mod = "", file = "", width, height, left, top] = gamebanana;
		const pick: StillPick = { file, kind: "gamebanana", mod };
		if (width) {
			pick.crop = {
				height: Number(height),
				left: Number(left),
				top: Number(top),
				width: Number(width),
			};
		}
		return pick;
	}
	if (value.startsWith("wiki:")) {
		const file = value.slice("wiki:".length).trim();
		if (!PICTURE_FILE.test(file)) {
			throw new Error(`${mapName}: a TF2 Wiki pick names a .jpg or .png file`);
		}
		return { file, kind: "wiki" };
	}
	throw new Error(
		`${mapName}: a pick is a screenshot number, "workshop:<id>[#<n>]", "wiki:<file>", "gamebanana:<mod>#<file>[@<w>x<h>+<x>+<y>]", "capture", "preview" or "skip"`
	);
}

/** Every picture an entry of ./picks.ts asks for, the cover first. */
export function parsePicks(
	mapName: string,
	value: PickValue | undefined
): StillPick[] {
	if (typeof value !== "object") {
		return [parsePick(mapName, value)];
	}
	const picks = value.map((one) => parsePick(mapName, one));
	if (picks.length === 0 || picks.some((p) => p.kind !== "gamebanana")) {
		throw new Error(`${mapName}: a list holds "gamebanana:" picks only`);
	}
	return picks;
}

/** A map name as a server or a list writes it, with its Workshop id if any. */
export interface MapRef {
	/** Lower-case BSP name: the key of the map's records. */
	name: string;
	workshopId: string | null;
}

/** `workshop_<id>`: a UMC cycle key, and the name the library kept for some maps. */
const UMC_WORKSHOP = /^workshop_(\d{1,20})$/u;

/** Reads `cp_foo`, `workshop/cp_foo.ugc123`, `workshop_123`; null for anything else. */
export function mapRef(raw: string): MapRef | null {
	const text = raw.trim().toLowerCase();
	const workshop = WORKSHOP_MAP.exec(text);
	const name = workshop ? (workshop[1] ?? "") : text;
	if (!MAP_NAME.test(name) || WORKSHOP_ID.test(name)) {
		return null;
	}
	const id = workshop?.[2] ?? UMC_WORKSHOP.exec(name)?.[1];
	return { name, workshopId: id ?? null };
}

/** The maps of a server rotation file: one per line, `//` comments. */
export function rotationMaps(text: string): MapRef[] {
	const out: MapRef[] = [];
	for (const line of text.split("\n")) {
		const first = line.replace(COMMENT, "").trim().split(SPACE)[0] ?? "";
		const ref = first ? mapRef(first) : null;
		if (ref) {
			out.push(ref);
		}
	}
	return out;
}

/** One map entry of a UMC map cycle, commented out or not. */
const UMC_ENTRY = /^[ \t]*((?:\/\/[ \t]*)*)"([^"\n]+)"[ \t]*\{([^{}\n]*)\}/gmu;
const UMC_DISPLAY = /"display"\s*"([^"\s]+)/u;

/**
 * The maps of a UMC map cycle (game/custom/hub/umc_mapcycle.txt): the live
 * entries, and the Workshop id of every `"workshop_<id>" { "display"
 * "<map> (Group)" }` entry, commented-out ones too.
 */
export function umcMaps(text: string): {
	live: MapRef[];
	workshop: Map<string, string>;
} {
	const live: MapRef[] = [];
	const workshop = new Map<string, string>();
	for (const match of text.matchAll(UMC_ENTRY)) {
		const commented = (match[1] ?? "") !== "";
		const key = match[2] ?? "";
		const id = UMC_WORKSHOP.exec(key)?.[1];
		const display = UMC_DISPLAY.exec(match[3] ?? "")?.[1];
		const ref = mapRef(id ? (display ?? "") : key);
		if (!ref) {
			continue;
		}
		if (id) {
			workshop.set(ref.name, id);
			ref.workshopId = id;
		}
		if (!commented) {
			live.push(ref);
		}
	}
	return { live, workshop };
}

/** A map name without its version tokens: `koth_teien_rc6` → `koth_teien`. */
export function mapStem(name: string): string {
	let stem = name.toLowerCase();
	for (let i = 0; i < MAX_VERSION_TAILS; i += 1) {
		const next = stem.replace(VERSION_TAIL, "");
		if (next === stem || !next.includes("_")) {
			break;
		}
		stem = next;
	}
	return stem;
}

const INFOBOX_FILE = /\|\s*map-file-name\s*=([^\n|}]*)/u;
const INFOBOX_IMAGE = /\|\s*map-image\s*=([^\n|}]*)/u;
/** Valve's MvM pages show the film poster of the map, not the map. */
const POSTER = /^poster\s/iu;
const FILE_NAME_SPLIT = /<br\s*\/?>|[\s,;]+/iu;

/** The map file names and picture of a Wiki map page's `{{Map infobox}}`. */
export function readInfobox(content: string): {
	image: string | null;
	names: string[];
} {
	const names = (INFOBOX_FILE.exec(content)?.[1] ?? "")
		.split(FILE_NAME_SPLIT)
		.map((name) => name.trim().toLowerCase())
		.filter((name) => MAP_NAME.test(name));
	const image = INFOBOX_IMAGE.exec(content)?.[1]?.trim() ?? "";
	const shows = PICTURE_FILE.test(image) && !POSTER.test(image);
	return { image: shows ? image : null, names };
}

/** Wiki picture by map name: exact names first, then a stem only one page has. */
export function wikiPictureIndex(
	pages: readonly { image: string | null; names: string[] }[]
): (name: string) => string | null {
	const exact = new Map<string, string>();
	const stems = new Map<string, string | null>();
	for (const page of pages) {
		if (!page.image) {
			continue;
		}
		for (const name of page.names) {
			exact.set(name, page.image);
			const stem = mapStem(name);
			const seen = stems.get(stem);
			stems.set(
				stem,
				seen === undefined || seen === page.image ? page.image : null
			);
		}
	}
	return (name) =>
		exact.get(name.toLowerCase()) ?? stems.get(mapStem(name)) ?? null;
}

/** Width over height is screen-shaped for the source. */
export function fitsScreen(
	width: number,
	height: number,
	minAspect = MIN_ASPECT
): boolean {
	const aspect = width / Math.max(1, height);
	return aspect >= minAspect && aspect <= MAX_ASPECT;
}

export interface MeasuredShot {
	height: number;
	/** 1 is the first screenshot of the page. */
	shot: number;
	width: number;
}

/** The widest screen-shaped screenshot; the page's order breaks a tie. */
export function bestShot(
	shots: readonly MeasuredShot[],
	minWidth = MIN_WORKSHOP_WIDTH
): MeasuredShot | null {
	let best: MeasuredShot | null = null;
	for (const shot of shots) {
		if (
			fitsScreen(shot.width, shot.height) &&
			shot.width > (best?.width ?? 0)
		) {
			best = shot;
		}
	}
	return best && best.width >= minWidth ? best : null;
}

/**
 * The screenshot to keep. One picked by hand is taken as it is: somebody looked
 * at it, so a 4:3 or small one is fine when the page has none better (#5305).
 */
export function chosenShot(
	shots: readonly MeasuredShot[],
	byHand: boolean
): MeasuredShot | null {
	return byHand ? (shots[0] ?? null) : bestShot(shots);
}

/** One approved or hidden picture of a map, newest first in a list. */
export interface CoverShot {
	id: string;
	kind: string;
	status: string;
	url: string;
}

/**
 * The cover to write once a scraped shot is saved, or null to keep the
 * record as it is. A cover staff chose among other pictures stays; else the
 * newest picture of a better kind wins (@hype/contracts/maps-cover); else the
 * new scraped shot. A menu picture never wins over a real view of the map. A
 * shot picked by hand (./picks.ts) gives way to a picture staff uploaded only.
 */
export function coverAfterScrape(
	coverId: string | null,
	shots: readonly CoverShot[],
	scrapedId: string,
	byHand = false
): string | null {
	const approved = shots.filter((s) => s.status === "approved");
	const views = approved.filter((s) => !isMenuPicture(s.url));
	if (byHand) {
		const uploads = views.filter((s) => s.kind === "upload");
		const next = pickCover(uploads, coverId)?.id ?? scrapedId;
		return next === coverId ? null : next;
	}
	const current = approved.find((s) => s.id === coverId);
	if (current && current.kind !== "scraped" && !isMenuPicture(current.url)) {
		return null;
	}
	const best = pickCover(views, null);
	const better = best && coverRank(best.kind) < coverRank("scraped");
	const next = better ? best.id : scrapedId;
	return next === coverId ? null : next;
}

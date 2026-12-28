/**
 * The lobby stage's backdrop: one of TF2's own main menu backgrounds, a new
 * one each visit. The pictures come from the game files
 * (tf/materials/console/background_*_widescreen.vtf in tf2_textures_dir.vpk),
 * drawn at 16:9 as the game draws them, in public/servers/menu (credits in
 * CREDITS.txt there). In October the Halloween set takes over: Titan's own
 * scene and the game's Scream Fortress menus. A shuffle bag kept for the
 * browser session shows each once before any repeats. The picture is the
 * largest thing on the page, so the server sends it in the HTML (#3118): the
 * browser draws the next visit's from the bag and leaves its name in a cookie.
 * Pure but for the session store and that cookie (bun-tested in
 * menu-backdrops.test.ts).
 */

export interface MenuBackdrop {
	key: string;
	/** Widths the picture is served at (16:9), smallest first. */
	widths: readonly number[];
}

const SMALL = [1280, 1820] as const;
const LARGE = [1280, 1920, 2560] as const;

/** Every everyday main menu background the game ships, by its file name. */
export const MENU_BACKDROPS: readonly MenuBackdrop[] = [
	{ key: "classic01", widths: SMALL },
	{ key: "classic02", widths: SMALL },
	{ key: "2fort", widths: LARGE },
	{ key: "gravelpit", widths: LARGE },
	{ key: "mvm", widths: LARGE },
	{ key: "summer2023", widths: SMALL },
	{ key: "upward", widths: LARGE },
	{ key: "xmas2011", widths: SMALL },
	{ key: "xmas2020", widths: SMALL },
	{ key: "xmas2023", widths: LARGE },
];

/**
 * October's set (#133): Titan's Halloween scene, made in Source Filmmaker by
 * AstralFaif, then the game's Scream Fortress menu scenes, oldest first.
 */
export const HALLOWEEN_BACKDROPS: readonly MenuBackdrop[] = [
	{ key: "halloween-titan", widths: [1280, 1920] },
	{ key: "halloween", widths: SMALL },
	{ key: "halloween2011", widths: SMALL },
	{ key: "halloween2012", widths: SMALL },
	{ key: "halloween2013", widths: SMALL },
	{ key: "halloween2014", widths: SMALL },
	{ key: "halloween2015", widths: SMALL },
	{ key: "halloween2017", widths: SMALL },
];

const OCTOBER = 9;

/**
 * Whether the stage is in its Halloween dress: through October (the visitor's
 * own calendar, as the launcher counts it). The `season` of a page opened with
 * `?season=halloween` shows it at any time, to look at it. The dress goes over
 * the picture of the map on the card too, or it would hardly ever show.
 */
export function isHalloween(now: Date, season: string | null): boolean {
	return season === "halloween" || now.getMonth() === OCTOBER;
}

/** The set to draw from: Halloween's in its season, else the everyday one. */
export function backdropsFor(
	now: Date,
	season: string | null = null
): readonly MenuBackdrop[] {
	return isHalloween(now, season) ? HALLOWEEN_BACKDROPS : MENU_BACKDROPS;
}

/** The session store key of the bag (the keys still to show). */
export const BAG_KEY = "titan.lobby.menu-bag";

/** The session cookie with the key of the next visit's backdrop. */
export const MENU_COOKIE = "titan-menu";

/** A srcset of one format: `/servers/menu/<key>-<w>.<ext> <w>w, ...`. */
export function menuSrcSet(b: MenuBackdrop, ext: "avif" | "webp"): string {
	return b.widths
		.map((w) => `/servers/menu/${b.key}-${w}.${ext} ${w}w`)
		.join(", ");
}

/** The fallback src: the largest webp. */
export function menuSrc(b: MenuBackdrop): string {
	return `/servers/menu/${b.key}-${b.widths.at(-1)}.webp`;
}

/**
 * Takes the next backdrop from the bag. The bag is the keys not yet shown
 * this session; an empty, missing or stale bag is refilled with every key
 * in a random order. The one on show now (`shown`) is never the pick. Gives
 * the pick and the bag left over.
 */
export function drawFromBag(
	bag: readonly string[] | null,
	random: () => number = Math.random,
	all: readonly MenuBackdrop[] = MENU_BACKDROPS,
	shown?: string
): { pick: MenuBackdrop; bag: string[] } {
	const known = new Set(all.map((b) => b.key));
	known.delete(shown ?? "");
	let left = (bag ?? []).filter((k) => known.has(k));
	if (left.length === 0) {
		left = [...known];
		for (let i = left.length - 1; i > 0; i -= 1) {
			const j = Math.floor(random() * (i + 1));
			[left[i], left[j]] = [left[j] as string, left[i] as string];
		}
	}
	const [key, ...rest] = left;
	const pick = all.find((b) => b.key === key) ?? (all[0] as MenuBackdrop);
	return { bag: rest, pick };
}

/** Reads the bag; null when there is none or the store is closed. */
function readBag(): string[] | null {
	try {
		const raw = sessionStorage.getItem(BAG_KEY);
		const parsed: unknown = raw ? JSON.parse(raw) : null;
		return Array.isArray(parsed)
			? parsed.filter((k): k is string => typeof k === "string")
			: null;
	} catch {
		return null;
	}
}

/**
 * The backdrop the server sends: the one the last visit drew for this one
 * (`next`, from the cookie), else any of the set.
 */
export function sentBackdrop(
	next: string | undefined,
	all: readonly MenuBackdrop[],
	random: () => number = Math.random
): MenuBackdrop {
	return (
		all.find((b) => b.key === next) ??
		(all[Math.floor(random() * all.length)] as MenuBackdrop)
	);
}

/** Draws a backdrop from the kept bag, not `shown`, and keeps the rest. */
function drawMenuBackdrop(
	all: readonly MenuBackdrop[],
	shown?: string
): MenuBackdrop {
	const { pick, bag } = drawFromBag(readBag(), Math.random, all, shown);
	try {
		sessionStorage.setItem(BAG_KEY, JSON.stringify(bag));
	} catch {
		// A closed store (private mode, blocked storage): still a random pick.
	}
	return pick;
}

/**
 * This visit's backdrop in the browser: the one the server sent, or another
 * when the visitor's own calendar is in the other season. Leaves the next
 * visit's in the cookie.
 */
export function settleBackdrop(
	sent: MenuBackdrop,
	season: string | null
): MenuBackdrop {
	const all = backdropsFor(new Date(), season);
	const shown = all.find((b) => b.key === sent.key) ?? drawMenuBackdrop(all);
	const next = drawMenuBackdrop(all, shown.key);
	// biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is not in every supported browser yet.
	document.cookie = `${MENU_COOKIE}=${next.key}; path=/servers; samesite=lax`;
	return shown;
}

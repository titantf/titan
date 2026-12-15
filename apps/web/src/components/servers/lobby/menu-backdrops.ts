/**
 * The lobby stage's backdrop: one of TF2's own main menu backgrounds, a new
 * one each visit. The pictures come from the game files
 * (tf/materials/console/background_*_widescreen.vtf in tf2_textures_dir.vpk),
 * drawn at 16:9 as the game draws them, in public/servers/menu (credits in
 * CREDITS.txt there). A shuffle bag kept for the browser session shows each
 * once before any repeats. Pure but for the session store (bun-tested in
 * menu-backdrops.test.ts).
 */

export interface MenuBackdrop {
	key: string;
	/** Widths the picture is served at (16:9), smallest first. */
	widths: readonly number[];
}

const SMALL = [1280, 1820] as const;
const LARGE = [1280, 1920, 2560] as const;

/** Every main menu background the game ships, by its file name. */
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

/** The session store key of the bag (the keys still to show). */
export const BAG_KEY = "titan.lobby.menu-bag";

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
 * in a random order. Gives the pick and the bag left over.
 */
export function drawFromBag(
	bag: readonly string[] | null,
	random: () => number = Math.random,
	all: readonly MenuBackdrop[] = MENU_BACKDROPS
): { pick: MenuBackdrop; bag: string[] } {
	const known = new Set(all.map((b) => b.key));
	let left = (bag ?? []).filter((k) => known.has(k));
	if (left.length === 0) {
		left = all.map((b) => b.key);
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

/** Draws this visit's backdrop and keeps the rest of the bag. */
export function drawMenuBackdrop(): MenuBackdrop {
	const { pick, bag } = drawFromBag(readBag());
	try {
		sessionStorage.setItem(BAG_KEY, JSON.stringify(bag));
	} catch {
		// A closed store (private mode, blocked storage): still a random pick.
	}
	return pick;
}

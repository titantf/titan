// Where a titan.tf page sits in the window, and what it is called. The page
// is a native view above everything the launcher draws (src-tauri/src/
// site_view.rs), so it has to make room: it ends above a toast or the update
// prompt and goes away while a menu or dialog is over it. Unit tested.
import type { SiteArea } from "./types";

/** Air between the page and something it ends above. */
const GAP = 8;
/** A page shorter than this is no use: hide it instead. */
const MIN_HEIGHT = 120;

const overlaps = (a: SiteArea, b: SiteArea) =>
	a.x < b.x + b.width &&
	b.x < a.x + a.width &&
	a.y < b.y + b.height &&
	b.y < a.y + a.height;

/**
 * The area left for the page, or null to hide it. `covers`: open menus and
 * dialogs; `notes`: cards in the bottom corner.
 */
export function siteArea(
	area: SiteArea,
	covers: readonly SiteArea[],
	notes: readonly SiteArea[]
): SiteArea | null {
	if (covers.some((cover) => overlaps(area, cover))) {
		return null;
	}
	const below = notes.filter((note) => overlaps(area, note));
	const bottom = Math.min(
		area.y + area.height,
		...below.map((note) => note.y - GAP)
	);
	const height = bottom - area.y;
	return height < MIN_HEIGHT || area.width < 1 ? null : { ...area, height };
}

/** How often a page that got no answer looks whether titan.tf is back. */
const LOOK_AGAIN_MS = 5000;

/**
 * Asks until titan.tf answers, then runs `then` once. The launcher's own
 * offline state isn't enough: one answer that failed or came too late doesn't
 * change it, so nothing would say that titan.tf is "back". Returns a stop.
 */
export function whenAnswered(
	ask: () => Promise<boolean>,
	then: () => void,
	every = LOOK_AGAIN_MS
): () => void {
	let stopped = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const look = async () => {
		const answered = await ask().catch(() => false);
		if (stopped) {
			return;
		}
		if (answered) {
			then();
		} else {
			timer = setTimeout(look, every);
		}
	};
	timer = setTimeout(look, every);
	return () => {
		stopped = true;
		clearTimeout(timer);
	};
}

const SITE_SUFFIX = / · (?:Titan|titan\.tf)$/u;
/** The home page's search title, "titan.tf · Team Fortress 2 servers, ...". */
const HOME_TITLE = /^titan\.tf · /u;

/** The page's title without the site's name; the feed is "Home" on the site. */
export function siteTitle(title: string, feed: boolean): string {
	const name = HOME_TITLE.test(title)
		? ""
		: title.replace(SITE_SUFFIX, "").trim();
	if (feed && (name === "" || name === "Home")) {
		return "Feed";
	}
	return name === "" || name === "Titan" ? "titan.tf" : name;
}

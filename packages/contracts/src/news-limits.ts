// Limits of news bots (RSS feeds posted to the Activity feed), shared by the
// server's checks and the admin form. No imports: client components read
// these without pulling zod in (see zod-free.test.ts).

/** How often a feed may be checked, in minutes. 15 is the fastest. */
export const NEWS_INTERVALS = [15, 30, 60, 180, 360] as const;
export const NEWS_DEFAULT_INTERVAL = 30;

/** Most posts a bot makes in one UTC day. */
export const NEWS_DAILY_CAP_MIN = 1;
export const NEWS_DAILY_CAP_MAX = 24;
export const NEWS_DEFAULT_DAILY_CAP = 6;

/**
 * Most posts one check makes: a burst of new items never floods the feed.
 * Newer items win; the rest are skipped, not queued.
 */
export const NEWS_FETCH_CAP = 3;

/** Length of a bot's name. */
export const NEWS_NAME_MIN = 3;
export const NEWS_NAME_MAX = 40;

/** Longest feed address staff can save. */
export const NEWS_URL_MAX = 500;

/** Stored lengths of an item's plain text (the web cuts excerpts at 180). */
export const NEWS_TITLE_MAX = 200;
export const NEWS_EXCERPT_MAX = 400;
/** Stored length of a bot's "about" text (the feed's own description). */
export const NEWS_ABOUT_MAX = 280;

/** Bots one player can mute. */
export const NEWS_MUTE_MAX = 200;

/** This many failed checks in a row and the feed counts as failing. */
export const NEWS_FAILING_AFTER = 3;

/** A bot picture upload: PNG, JPEG or WebP up to this many bytes. */
export const NEWS_PICTURE_MAX_BYTES = 200 * 1024;
export const NEWS_PICTURE_TYPES = [
	"image/png",
	"image/jpeg",
	"image/webp",
] as const;

/** What a staff audit line about a feed records. */
export const FEED_ACTIONS = [
	"create",
	"delete",
	"pause",
	"resume",
	"test",
	"update",
] as const;

/**
 * The site's own domain: a feed may not point at it or at any name under it
 * (the site would be reading itself).
 */
export const NEWS_OWN_DOMAIN = "titan.tf";

const TRAILING_DOT = /\.$/u;

/** True for the site's own host names ("titan.tf", "www.titan.tf", ...). */
export function isOwnHost(host: string): boolean {
	const name = host.toLowerCase().replace(TRAILING_DOT, "");
	return name === NEWS_OWN_DOMAIN || name.endsWith(`.${NEWS_OWN_DOMAIN}`);
}

/** Bounds of one outside fetch. Security limits, not product settings. */
export const NEWS_FEED_MAX_BYTES = 2 * 1024 * 1024;
export const NEWS_FEED_TIMEOUT_MS = 10_000;
/** Redirects one fetch follows at most, each checked like the first address. */
export const NEWS_MAX_REDIRECTS = 3;
/** Most checks the scheduled job runs in one minute. */
export const NEWS_CHECKS_PER_RUN = 20;
/** Test fetches one staff member may run per minute. */
export const NEWS_TESTS_PER_MINUTE = 10;

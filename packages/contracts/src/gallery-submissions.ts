/**
 * Screenshot submissions to the titan.tf/weare wall: players send in their
 * own TF2 screenshots, staff accept or reject them at /admin/gallery. An
 * accepted screenshot becomes a GalleryImage of the "weare" set
 * (`@hype/contracts/gallery`).
 *
 * The page of a map takes them too (#426): the same form, limits and queue,
 * with `place` "map" and the map. Accepted, it joins the "maps" set and shows
 * in that map's gallery, and staff can make it the map's thumbnail.
 *
 * Videos for the wall join the same queue: ./gallery-videos.
 *
 * Import-free (no zod) so the site's form can read the limits; the request
 * and response shapes are in ./gallery-submissions-schemas.
 *
 * Routes (apps/server/src/routes/gallery-submissions.ts), under
 * `/api/gallery/submissions`:
 *   GET    /status                   open or closed, and the limits (public)
 *   GET    /mine                     the caller's submissions, limits, ban
 *   POST   /                         multipart: file, year, caption?, map?, own, place?, showName?
 *   GET    /:id/image                the picture (uploader or staff)
 *   DELETE /:id                      take back your own, pending or turned down
 *   GET    /admin                    staff queue (mod)
 *   POST   /admin/:id/accept         put it on the wall or in its map's gallery (mod)
 *   POST   /admin/:id/reject         reject with a reason (mod)
 *   POST   /admin/:id/take-down      take an accepted one down again (mod)
 *   POST   /admin/pictures/:set/:key/take-down   take any picture down, also one
 *                                    nobody sent in here (mod)
 *   GET    /admin/bans               who may not submit (mod)
 *   PUT    /admin/bans/:userId       stop a player submitting (mod)
 *   DELETE /admin/bans/:userId       let them submit again (mod)
 *   PUT    /admin/map-pictures/:key/thumbnail   the map's thumbnail (mod)
 *   DELETE /admin/map-pictures/:key/thumbnail   the usual one again (mod)
 */

/** The set of the players' screenshots of maps (./gallery holds zod). */
export const GALLERY_MAP_SET = "maps";

export const GALLERY_SUBMISSIONS_PATH = "/api/gallery/submissions";

/** Where the form sits on the site (the launcher opens this). */
export const GALLERY_SUBMIT_HREF = "/weare#submit";
/** The player's list of what they sent in (notifications link here). */
export const GALLERY_MY_SUBMISSIONS_HREF = "/weare#my-submissions";

/** Where a screenshot goes: the We Are Titan wall or its map's gallery. */
export const GALLERY_PLACES = ["wall", "map"] as const;
export type GalleryPlace = (typeof GALLERY_PLACES)[number];

/** The part of a map's page with its players' screenshots. */
export const GALLERY_MAP_PANEL = "screenshots";
/** The page of `map`; `hash` is a part of it or one of its dialogs. */
export const galleryMapHref = (
	map: string,
	hash: string = GALLERY_MAP_PANEL
): string => `/maps/${encodeURIComponent(map)}#${hash}`;

/** An accepted picture, open where it hangs: the wall or its map's page. */
export const galleryPictureHref = (
	{ map, place }: { map: string | null; place: GalleryPlace },
	key: string
): string => {
	const page =
		place === "map" && map ? `/maps/${encodeURIComponent(map)}` : "/weare";
	return `${page}?photo=${encodeURIComponent(key)}`;
};

const MIB = 1024 * 1024;

export const GALLERY_SUBMISSION_LIMITS = {
	/**
	 * Largest file. Under the web tier's 10 MB proxy body cap
	 * (Next `proxyClientMaxBodySize`), with room for the form around it.
	 */
	uploadBytes: 8 * MIB,
	/** Request body cap of the upload route: the file plus the form fields. */
	bodyBytes: 8 * MIB + 64 * 1024,
	/** Screenshots one player may send in per UTC day. */
	perDay: 5,
	/** Smallest screenshot accepted (a 720p game window). */
	minWidth: 1280,
	minHeight: 720,
	/** Longest side and most pixels read (two 4K screens side by side). */
	maxEdge: 7680,
	maxPixels: 3840 * 2160 * 2,
	captionMax: 200,
	/** The pending bucket deletes a file this many days after upload. */
	pendingDays: 7,
} as const;

/** File types the form takes (read from the bytes on the server). */
export const GALLERY_SUBMISSION_TYPES = [
	"image/jpeg",
	"image/png",
	"image/webp",
] as const;

/** Multipart field names of `POST /api/gallery/submissions`. */
export const GALLERY_SUBMISSION_FIELDS = {
	caption: "caption",
	file: "file",
	map: "map",
	/** "true": the player says they took the screenshot themselves. */
	own: "own",
	/** "map": for the gallery of the map in `map`. Left out: the wall. */
	place: "place",
	/** "false": the wall does not name the player. Left out: it does. */
	showName: "showName",
	/** The year it was taken: exactly one per post (`galleryYears`). */
	year: "year",
} as const;

/** TF2 came out in 2007: no screenshot of it is older. */
export const GALLERY_FIRST_YEAR = 2007;

/** The first time zone to reach a new year is 14 hours ahead of UTC. */
const FIRST_ZONE_MS = 14 * 3_600_000;

/** The newest year a post can have: the one it already is somewhere on Earth. */
export const galleryLastYear = (now = new Date()): number =>
	new Date(now.getTime() + FIRST_ZONE_MS).getUTCFullYear();

/** Every year a post can have, newest first. */
export const galleryYears = (now = new Date()): number[] => {
	const last = galleryLastYear(now);
	return Array.from(
		{ length: last - GALLERY_FIRST_YEAR + 1 },
		(_, i) => last - i
	);
};

/** What the player sees. "accepting" on the server reads as pending. */
export const GALLERY_SUBMISSION_STATUSES = [
	"pending",
	"accepted",
	"rejected",
] as const;
export type GallerySubmissionStatus =
	(typeof GALLERY_SUBMISSION_STATUSES)[number];

/** Why staff turn a screenshot down; "other" needs a note. */
export const GALLERY_REJECT_REASONS = {
	not_tf2: "Not a TF2 screenshot",
	not_own: "Not your own screenshot",
	duplicate: "Already in our gallery",
	low_quality: "Blurry, dark or hard to make out",
	menus: "Mostly menus, HUD or the scoreboard",
	rules: "Breaks the site rules",
	other: "Other",
} as const;
export type GalleryRejectReason = keyof typeof GALLERY_REJECT_REASONS;
export const GALLERY_REJECT_REASON_IDS = Object.keys(
	GALLERY_REJECT_REASONS
) as [GalleryRejectReason, ...GalleryRejectReason[]];

/** The words of a reason, for a screenshot or for a video. */
export const galleryRejectLabel = (
	reason: GalleryRejectReason,
	video: boolean
): string => {
	const label = GALLERY_REJECT_REASONS[reason];
	return video ? label.replace("screenshot", "video") : label;
};

export const GALLERY_REJECT_NOTE_MAX = 300;
export const GALLERY_BAN_REASON_MAX = 300;

/** Error codes of the routes, for the site's messages and the tests. */
export const GALLERY_SUBMISSION_ERROR_CODES = {
	alreadyDecided: "SUBMISSION_ALREADY_DECIDED",
	animated: "SCREENSHOT_ANIMATED",
	banned: "SUBMISSIONS_BANNED",
	closed: "SUBMISSIONS_CLOSED",
	dailyLimit: "SUBMISSIONS_DAILY_LIMIT",
	dimensions: "SCREENSHOT_DIMENSIONS",
	duplicate: "SCREENSHOT_DUPLICATE",
	fileGone: "SCREENSHOT_FILE_GONE",
	notAPicture: "SCREENSHOT_NOT_A_PICTURE",
	notFound: "SUBMISSION_NOT_FOUND",
	notOwn: "SCREENSHOT_NOT_OWN",
	pictureNotFound: "PICTURE_NOT_FOUND",
	tooLarge: "SCREENSHOT_TOO_LARGE",
	tooSmall: "SCREENSHOT_TOO_SMALL",
	unknownMap: "SCREENSHOT_UNKNOWN_MAP",
	unreadable: "SCREENSHOT_UNREADABLE",
} as const;

/** Rows per page of the staff queue. */
export const GALLERY_ADMIN_PAGE_SIZE = 20;
/** Rows of "My submissions". */
export const GALLERY_MINE_LIMIT = 50;

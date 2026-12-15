/**
 * Screenshot submissions to the titan.tf/weare wall: players send in their
 * own TF2 screenshots, staff accept or reject them at /admin/gallery. An
 * accepted screenshot becomes a GalleryImage of the "weare" set
 * (`@hype/contracts/gallery`).
 *
 * Import-free (no zod) so the site's form can read the limits; the request
 * and response shapes are in ./gallery-submissions-schemas.
 *
 * Routes (apps/server/src/routes/gallery-submissions.ts), under
 * `/api/gallery/submissions`:
 *   GET    /mine                     the caller's submissions, limits, ban
 *   POST   /                         multipart: file, caption?, map?, own
 *   GET    /:id/image                the picture (uploader or staff)
 *   GET    /admin                    staff queue (mod)
 *   POST   /admin/:id/accept         put it on the wall (mod)
 *   POST   /admin/:id/reject         reject with a reason (mod)
 *   GET    /admin/bans               who may not submit (mod)
 *   PUT    /admin/bans/:userId       stop a player submitting (mod)
 *   DELETE /admin/bans/:userId       let them submit again (mod)
 */

export const GALLERY_SUBMISSIONS_PATH = "/api/gallery/submissions";

/** Where the form sits on the site (the launcher opens this). */
export const GALLERY_SUBMIT_HREF = "/weare#submit";
/** The player's list of what they sent in (notifications link here). */
export const GALLERY_MY_SUBMISSIONS_HREF = "/weare#my-submissions";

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
} as const;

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
	duplicate: "Already on the wall",
	low_quality: "Blurry, dark or hard to make out",
	menus: "Mostly menus, HUD or the scoreboard",
	rules: "Breaks the site rules",
	other: "Other",
} as const;
export type GalleryRejectReason = keyof typeof GALLERY_REJECT_REASONS;
export const GALLERY_REJECT_REASON_IDS = Object.keys(
	GALLERY_REJECT_REASONS
) as [GalleryRejectReason, ...GalleryRejectReason[]];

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
	tooLarge: "SCREENSHOT_TOO_LARGE",
	tooSmall: "SCREENSHOT_TOO_SMALL",
	unreadable: "SCREENSHOT_UNREADABLE",
} as const;

/** Rows per page of the staff queue. */
export const GALLERY_ADMIN_PAGE_SIZE = 20;
/** Rows of "My submissions". */
export const GALLERY_MINE_LIMIT = 50;

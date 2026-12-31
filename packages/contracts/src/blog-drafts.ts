/**
 * Blog posts by community writers (#232). Staff give a player the writer role;
 * a writer keeps their own drafts and sends them for review; staff publish one
 * or turn it down with a reason. Drafts and the role have their own records:
 * a draft becomes a blog post only when staff publish it, and from then on the
 * writer cannot change it.
 *
 * Import-free (no zod) so the site can read the paths and codes; the request
 * and response shapes are in ./blog-drafts-schemas.
 *
 * Routes under `BLOG_DRAFTS_PATH` (the signed-in player's own drafts only):
 *   GET    /                 their drafts, and whether they are a writer
 *   POST   /                 a new draft (writer)
 *   GET    /:id              one of their drafts, with its text
 *   PATCH  /:id              change it (writer; not while in review or published)
 *   DELETE /:id              delete it (not while in review or published)
 *   POST   /:id/submit       send it for review (writer)
 *   POST   /:id/withdraw     take it back from review
 * Under `BLOG_DRAFTS_STAFF_PATH`:
 *   GET    /                 what was sent in, by status (mod)
 *   GET    /:id              one post waiting for a decision, with its text (mod)
 *   POST   /:id/publish      put it on the blog (admin)
 *   POST   /:id/reject       turn it down with a reason (admin)
 * Under `BLOG_WRITERS_PATH`:
 *   GET    /                 everyone with the writer role (mod)
 *   PUT    /:userId          give a player the role (admin)
 *   DELETE /:userId          take it away (admin)
 */

export const BLOG_DRAFTS_PATH = "/api/social/blog-drafts";
export const BLOG_DRAFTS_STAFF_PATH = "/api/social/staff/blog-drafts";
export const BLOG_WRITERS_PATH = "/api/social/staff/blog-writers";

/** The writer's own page (notifications link here). */
export const BLOG_DRAFTS_HREF = "/blog/drafts";
export const BLOG_DRAFT_NEW_HREF = "/blog/drafts/new";
export const blogDraftHref = (id: string): string =>
	`${BLOG_DRAFTS_HREF}/${encodeURIComponent(id)}`;

/** The staff page: posts waiting, decided posts and the writers. */
export const WRITER_POSTS_HREF = "/admin/writers";

/**
 * draft → review → published (final) or rejected. A rejected draft can be
 * changed and sent again; one in review goes back to draft when its writer
 * takes it back.
 */
export const BLOG_DRAFT_STATUSES = [
	"draft",
	"review",
	"rejected",
	"published",
] as const;
export type BlogDraftStatus = (typeof BLOG_DRAFT_STATUSES)[number];

/** What staff can list. A draft that was not sent stays with its writer. */
export const BLOG_DRAFT_STAFF_STATUSES = [
	"review",
	"published",
	"rejected",
] as const;
export type BlogDraftStaffStatus = (typeof BLOG_DRAFT_STAFF_STATUSES)[number];

export const BLOG_TITLE_MAX = 200;
export const BLOG_CONTENT_MAX = 100_000;
export const BLOG_PATCH_NUMBER_MAX = 32;

/** Drafts one writer may have that are not published yet. */
export const BLOG_DRAFTS_OPEN_MAX = 20;

/** Error codes of the routes, for the site's messages and the tests. */
export const BLOG_DRAFT_ERROR_CODES = {
	/** Saved again since the text on the screen was loaded. */
	changed: "DRAFT_CHANGED",
	/** The draft waits for staff: take it back first. */
	inReview: "DRAFT_IN_REVIEW",
	limit: "DRAFT_LIMIT",
	notAWriter: "NOT_A_WRITER",
	/** Withdraw: the draft is not in review. */
	notInReview: "DRAFT_NOT_IN_REVIEW",
	/** Staff: decided by someone else, taken back, or sent again since. */
	notWaiting: "DRAFT_NOT_WAITING",
	playerNotFound: "PLAYER_NOT_FOUND",
	published: "DRAFT_PUBLISHED",
} as const;

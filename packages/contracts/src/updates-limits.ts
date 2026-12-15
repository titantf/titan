/**
 * Updates hub (/updates): the zod-free constants and labels shared by the
 * server, the web pages and the importers. Shapes live in ./updates.
 */

/** What an entry is. The hub filters on it. */
export const UPDATE_TYPES = [
	"announcement",
	"blog",
	"patch",
	"event",
	"update",
	"promo",
] as const;
export type UpdateType = (typeof UPDATE_TYPES)[number];

/** Plural labels of the type filter and the card's type chip. */
export const UPDATE_TYPE_LABELS: Record<UpdateType, string> = {
	announcement: "Announcements",
	blog: "Blog",
	event: "Events",
	patch: "Patch notes",
	promo: "Promos",
	update: "Updates",
};

/** One entry of a type, for the card chip. */
export const UPDATE_TYPE_LABEL: Record<UpdateType, string> = {
	announcement: "Announcement",
	blog: "Blog",
	event: "Event",
	patch: "Patch notes",
	promo: "Promo",
	update: "Update",
};

/** Where an entry came from. Import key: (kind, id). */
export const UPDATE_SOURCE_KINDS = [
	"steam",
	"hype-blog",
	"hype-patches",
	"hype-events",
	"hype-pages",
	"legacy",
] as const;
export type UpdateSourceKind = (typeof UPDATE_SOURCE_KINDS)[number];

/** Label of the source line on the entry page. */
export const UPDATE_SOURCE_LABELS: Record<UpdateSourceKind, string> = {
	"hype-blog": "Blog",
	"hype-events": "Events",
	"hype-pages": "titan.tf",
	"hype-patches": "Patch notes",
	legacy: "Old titan.tf",
	steam: "Steam group",
};

/** Existing hype records an entry can point at (it shows their content). */
export const UPDATE_REF_KINDS = [
	"blog",
	"patch",
	"event",
	"calendar",
	"advent",
	"secret-santa",
	"page",
] as const;
export type UpdateRefKind = (typeof UPDATE_REF_KINDS)[number];

/** Media kinds kept on the site's own storage. */
export const UPDATE_MEDIA_KINDS = ["image", "emoticon"] as const;
export type UpdateMediaKind = (typeof UPDATE_MEDIA_KINDS)[number];

/** Cards per hub page. */
export const UPDATES_PAGE_SIZE = 24;
/** Longest search term the hub accepts. */
export const UPDATES_QUERY_MAX = 100;
/** Longest summary (one line of plain text). */
export const UPDATE_SUMMARY_MAX = 200;
/** Longest slug. */
export const UPDATE_SLUG_MAX = 96;
/** Items in the RSS feed. */
export const UPDATES_RSS_LIMIT = 50;

/** The body format: the site's rich text dialect (Markdown + legacy tags). */
export const UPDATE_BODY_FORMAT = "rich-text";

/** A slug: lower-case words and digits joined by single hyphens. */
export const UPDATE_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Site path of an entry. */
export const updatePath = (slug: string): string => `/updates/${slug}`;

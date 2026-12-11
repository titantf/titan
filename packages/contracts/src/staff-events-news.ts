/**
 * Staff console: events manager (`GET /api/events/admin`) and news manager
 * (`/api/servers/admin/news*`, `/api/social/staff/blog*`,
 * `/api/social/staff/patches*`). Response types and the few limits both
 * sides must agree on. No zod here: the web dialogs import this file.
 * Dates are ISO strings; the staff console prints them in UTC.
 */
import type { RepeatInterval } from "./events";
import type { PageResult } from "./pagination";

/* --------------------------------- events -------------------------------- */

/** Filter of the events list (`?status=`). `auto` = pending when any, else upcoming. */
export type StaffEventStatus =
	| "pending"
	| "upcoming"
	| "past"
	| "deleted"
	| "all";

/** What one row is right now (the state pill). `live` rows are in the upcoming list. */
export type StaffEventState =
	| "pending"
	| "upcoming"
	| "live"
	| "past"
	| "removed";

export interface StaffEventHost {
	avatar: string;
	/** User id (links to the player's staff page). */
	id: string;
	name: string;
	steamId: string;
}

/** A repeating event: the root row stands for every date. */
export interface StaffEventSeries {
	/** All dates of the series, the first one included. */
	dates: number;
	interval: Exclude<RepeatInterval, "none">;
	/** The next date that has not ended (and is not removed), if any. */
	next: { endAt: string | null; id: string; startAt: string } | null;
	/** Dates that have not ended and are not removed. */
	upcoming: number;
}

/** One row of `GET /api/events/admin` (series roots and single events). */
export interface StaffEventRow {
	/** `endAt == startAt`: the event covers its whole UTC day. */
	allDay: boolean;
	/** https image URL, or empty. */
	banner: string;
	/** The viewer may open the editor (the host, or admin and up). */
	canEdit: boolean;
	/**
	 * The viewer may reject or remove it: their own event, or the host has a
	 * lower role (the owner role may remove any). False once removed.
	 */
	canRemove: boolean;
	/** RSVPs: yes = going, maybe = interested. */
	counts: { maybe: number; no: number; yes: number };
	createdAt: string;
	deleted: boolean;
	endAt: string | null;
	/** null = hosted by Titan (no player host). */
	host: StaffEventHost | null;
	id: string;
	pending: boolean;
	/** Why it was removed or rejected; empty when no reason was given. */
	remarks: string;
	reviewedAt: string | null;
	/** Staff member who last approved, rejected or restored it. */
	reviewedBy: { id: string; name: string } | null;
	series: StaffEventSeries | null;
	startAt: string;
	state: StaffEventState;
	title: string;
}

export type StaffEventCounts = Record<StaffEventStatus, number>;

/**
 * `sort=` of the events list: start, soonest first; start, latest first;
 * newest submitted; most "going" RSVPs.
 */
export const STAFF_EVENT_SORTS = [
	"soonest",
	"latest",
	"newest",
	"going",
] as const;
export type StaffEventSort = (typeof STAFF_EVENT_SORTS)[number];

/** The order a status lists in when no `sort` is given. */
export const STAFF_EVENT_DEFAULT_SORT: Record<
	StaffEventStatus,
	StaffEventSort
> = {
	all: "latest",
	deleted: "newest",
	past: "latest",
	pending: "soonest",
	upcoming: "soonest",
};

export interface StaffEventList extends PageResult<StaffEventRow> {
	/** Events per status under the current search and filters. */
	counts: StaffEventCounts;
	/** The host the list is narrowed to (`host=`); null when it is not. */
	host: StaffEventHost | null;
	/** The order that was used (the status default when none was asked). */
	sort: StaffEventSort;
	/** The status that was listed (`auto` resolved). */
	status: StaffEventStatus;
}

/* ------------------------------ in-game news ----------------------------- */

/** Valve menu limit of the news message. */
export const IN_GAME_NEWS_BODY_MAX = 256;
export const IN_GAME_NEWS_TITLE_MAX = 256;
/** Characters the in-game menu shows on one line before it cuts the text. */
export const IN_GAME_NEWS_LINE_WIDTH = 40;

export type StaffNewsState = "live" | "scheduled" | "ended";
export type StaffNewsStatus = StaffNewsState | "all";

/** One row of `GET /api/servers/admin/news`. */
export interface StaffNewsRow {
	body: string;
	createdAt: string | null;
	/** Staff member who created it; null for imported rows. */
	createdBy: { id: string; name: string } | null;
	endsAt: string;
	id: string;
	/** https link, or empty. */
	link: string;
	startsAt: string;
	/** From `startsAt` / `endsAt` against the server clock. */
	state: StaffNewsState;
	title: string;
}

export type StaffNewsCounts = Record<StaffNewsStatus, number>;

/** `sort=` of the in-game news: ends soonest, starts soonest, newest start first. */
export const STAFF_NEWS_SORTS = ["ending", "starting", "newest"] as const;
export type StaffNewsSort = (typeof STAFF_NEWS_SORTS)[number];

/** The order a state lists in when no `sort` is given. */
export const STAFF_NEWS_DEFAULT_SORT: Record<StaffNewsStatus, StaffNewsSort> = {
	all: "newest",
	ended: "newest",
	live: "ending",
	scheduled: "starting",
};

export interface StaffNewsList extends PageResult<StaffNewsRow> {
	/** News per state under the current search. */
	counts: StaffNewsCounts;
	/** The order that was used (the state default when none was asked). */
	sort: StaffNewsSort;
}

/** Body of POST and PATCH `/api/servers/admin/news`. */
export interface StaffNewsInput {
	body: string;
	endsAt: string;
	link: string;
	startsAt: string;
	title: string;
}

/* --------------------------- blog and patch notes ------------------------ */

export type StaffPostKind = "blog" | "patches";
export type StaffPostState = "published" | "draft";
export type StaffPostFilter = StaffPostState | "all";

/** One row of `GET /api/social/staff/blog` and `/patches`. */
export interface StaffPostRow {
	/** The Discord announcement was sent. */
	announced: boolean;
	author: { id: string; name: string } | null;
	/** Public page (`/blog/:id`, `/patches/:number`). */
	href: string;
	id: string;
	/** Patch notes only: the version in the address. */
	number?: string;
	pinned: boolean;
	publishedAt: string | null;
	/** It has an activity feed post, so publishing again posts nothing new. */
	publishedBefore: boolean;
	state: StaffPostState;
	title: string;
	updatedAt: string | null;
	viewCount: number;
}

export type StaffPostCounts = Record<StaffPostFilter, number>;

/**
 * `sort=` of the blog and patch note lists: newest published first (default),
 * oldest first, title A to Z (case ignored), most viewed, and for patch
 * notes only the version, highest first ("2.10" above "2.9").
 */
export const STAFF_POST_SORTS = [
	"newest",
	"oldest",
	"title",
	"views",
	"version",
] as const;
export type StaffPostSort = (typeof STAFF_POST_SORTS)[number];

export interface StaffPostList extends PageResult<StaffPostRow> {
	/** Posts per state under the current search and the pinned filter. */
	counts: StaffPostCounts;
}

/** Body of `PATCH …/state`: at least one of the two. */
export interface StaffPostStateInput {
	pinned?: boolean;
	visible?: boolean;
}

export interface StaffPostStateResult {
	/** This request published it for the first time (feed post created). */
	firstPublish: boolean;
	item: StaffPostRow;
}

// Staff console, "People" managers: the players list, the team list and the
// Titan Plus subscribers list. Response types the web renders, plus the enum
// values the server validates query strings with.

import type { StaffRow } from "./admin";
import type { PageResult } from "./pagination";

/* -------------------------------------------------------------------------- */
/* Players (GET /api/admin/users)                                              */
/* -------------------------------------------------------------------------- */

/**
 * `sort=`: last seen on the website (default), newest account first, oldest
 * account first, name A to Z.
 */
export const ADMIN_USER_SORTS = ["seen", "joined", "oldest", "name"] as const;
export type AdminUserSort = (typeof ADMIN_USER_SORTS)[number];

/* -------------------------------------------------------------------------- */
/* Team (GET /api/admin/staff)                                                 */
/* -------------------------------------------------------------------------- */

export interface StaffList {
	items: StaffRow[];
}

/* -------------------------------------------------------------------------- */
/* Subscribers (GET /api/commerce/admin/subscribers)                           */
/* -------------------------------------------------------------------------- */

/** Titan Plus ends within this many days: "ending". */
export const SUBSCRIBER_ENDING_DAYS = 7;
/** Titan Plus ended within this many days: "ended". */
export const SUBSCRIBER_ENDED_DAYS = 30;

/**
 * - `active`: Titan Plus runs now (lifetime included);
 * - `ending`: ends within SUBSCRIBER_ENDING_DAYS;
 * - `lifetime`: never ends;
 * - `ended`: ended within the last SUBSCRIBER_ENDED_DAYS.
 */
export const SUBSCRIBER_STATUSES = [
	"active",
	"ending",
	"lifetime",
	"ended",
] as const;
export type SubscriberStatus = (typeof SUBSCRIBER_STATUSES)[number];

/**
 * `status=all`: everybody whose Titan Plus runs now, staff who only have it
 * as a staff perk included (`staffPerk: true` on those rows).
 */
export const SUBSCRIBER_STATUS_ALL = "all";

/** How the most recent Titan Plus time was obtained. */
export const SUBSCRIBER_SOURCES = [
	"paid", // card payment, or a payment a staff member recorded
	"keys", // paid with TF2 keys
	"granted", // given by staff for free
	"trial", // free trial or a free promotion
	"coupon", // promo code or gift card
	"unknown", // no record (imported from the old site)
] as const;
export type SubscriberSource = (typeof SUBSCRIBER_SOURCES)[number];

/**
 * `sort=`:
 * - `ending` (default): ending soonest first, lifetime last; for
 *   `status=ended` the most recently ended first;
 * - `newest`: latest `since` first; `longest`: earliest `since` first
 *   (players without a known `since` come last in both);
 * - `name`: A to Z without regard to case.
 */
export const SUBSCRIBER_SORTS = [
	"ending",
	"newest",
	"longest",
	"name",
] as const;
export type SubscriberSort = (typeof SUBSCRIBER_SORTS)[number];

export interface SubscriberRow {
	avatar: string;
	/** Whole days left, rounded up. `null` for lifetime, 0 once ended. */
	daysLeft: number | null;
	/** User id. */
	id: string;
	lifetime: boolean;
	/** Months bought or granted in total; 0 when unknown. */
	months: number;
	name: string;
	/** ISO date; `null` for lifetime. */
	plusUntil: string | null;
	/** A live subscription that is not set to cancel. */
	renews: boolean;
	/** First Titan Plus payment, grant, coupon or trial; `null` when unknown. */
	since: string | null;
	source: SubscriberSource;
	/** Staff member whose Titan Plus is only the staff perk (`status=all` only). */
	staffPerk: boolean;
	steamId: string;
}

export type SubscriberCounts = Record<SubscriberStatus, number>;

export type SubscriberPage = PageResult<SubscriberRow> & {
	/** Totals per status over all subscribers (not narrowed by `q`, `source` or `renews`). */
	counts: SubscriberCounts;
};

/** POST /api/commerce/admin/subscribers/:id/end response. */
export interface EndSubscriptionResult {
	ok: true;
	/** Where Titan Plus ends after the action (ISO date). */
	plusUntil: string;
	/** What it was before: ISO date, or `null` for lifetime. */
	previousPlusUntil: string | null;
}

/**
 * Secret Santa (`/secret-santa`, `/api/secret-santa/*`): limits, stages and
 * the response types the web reads. No zod: client components take the
 * constants from here without pulling it into the page.
 *
 * How it works: any signed-in player joins by putting a gift in (the items
 * leave their inventory into a sealed parcel). Players who are waiting are
 * matched as soon as there are two or more of them. The last match runs at
 * `signupClosesAt` (24 Dec, 23:00 UTC), parcels open on 25 Dec.
 */
import type { ItemCopyView } from "./item-copy";
import {
	defaultSantaSchedule,
	type SantaSchedule,
} from "./secret-santa-schedule";

export {
	defaultSantaSchedule,
	SANTA_OPEN_DAYS,
	type SantaSchedule,
} from "./secret-santa-schedule";

/** Items in one gift. */
export const SANTA_GIFT_MAX_ITEMS = 5;
/** Card message that travels with the parcel. */
export const SANTA_CARD_MAX = 500;

/** Drawn wrapping papers (cosmetic only). */
export const SANTA_PAPERS = [
	"kraft",
	"candy",
	"pine",
	"frost",
	"tartan",
] as const;
export type SantaPaper = (typeof SANTA_PAPERS)[number];

export const SANTA_PAPER_LABELS: Record<SantaPaper, string> = {
	candy: "Candy stripe",
	frost: "Frost dots",
	kraft: "Brown paper",
	pine: "Pine sprigs",
	tartan: "Red tartan",
};

/**
 * Where the event is: `join` while gifts can go in (players are matched as
 * they come), `waiting` between the last match and opening day, `open` while
 * parcels can be opened, `done` once the unopened ones were delivered.
 */
export const SANTA_STAGES = [
	"upcoming",
	"join",
	"waiting",
	"open",
	"done",
	"cancelled",
] as const;
export type SantaStage = (typeof SANTA_STAGES)[number];

export const SANTA_SCHEDULE_KEYS = [
	"signupOpensAt",
	"signupClosesAt",
	"opensAt",
	"deliverAt",
] as const satisfies readonly (keyof SantaSchedule)[];
export type SantaScheduleKey = (typeof SANTA_SCHEDULE_KEYS)[number];

export const SANTA_SCHEDULE_LABELS: Record<SantaScheduleKey, string> = {
	deliverAt: "Unopened gifts are delivered",
	opensAt: "Gifts can be opened",
	signupClosesAt: "Joining closes, last match",
	signupOpensAt: "Joining opens",
};

/** The stage a schedule puts an active event in at `now` (ms). */
export function santaStageAt(schedule: SantaSchedule, now: number): SantaStage {
	const at = (key: SantaScheduleKey) => Date.parse(schedule[key]);
	if (now < at("signupOpensAt")) {
		return "upcoming";
	}
	if (now < at("signupClosesAt")) {
		return "join";
	}
	if (now < at("opensAt")) {
		return "waiting";
	}
	return now < at("deliverAt") ? "open" : "done";
}

/** The next boundary after `now`, or null once the event is done. */
export function santaNextBoundary(
	schedule: SantaSchedule,
	now: number
): { at: string; key: SantaScheduleKey } | null {
	for (const key of SANTA_SCHEDULE_KEYS) {
		if (Date.parse(schedule[key]) > now) {
			return { at: schedule[key], key };
		}
	}
	return null;
}

export interface SantaEventView {
	/** Why the event was cancelled (staff reason). */
	cancelReason: string | null;
	id: string;
	/** Players with a gift in. A count, never a list. */
	joinedCount: number;
	/** Each item of a gift must be worth more than this (credits, cents). */
	minItemValueCents: number;
	schedule: SantaSchedule;
	stage: SantaStage;
	year: number;
}

/**
 * `waiting`: the gift is in, no match yet. `matched`: the gift has a
 * recipient (who stays secret until opening day). `returned`: the last match
 * found nobody to give to, so the gift went back.
 */
export type SantaEntryState = "waiting" | "matched" | "returned";
export interface SantaEntryView {
	matchedAt: string | null;
	state: SantaEntryState;
}

/** A named player. `profileHref` is null when the profile is private. */
export interface SantaPerson {
	avatar: string;
	name: string;
	profileHref: string | null;
}

/** One copy in a parcel (or one the player could give), with its details. */
export interface SantaParcelItem extends ItemCopyView {
	/** Inventory item id (the copy itself). */
	id: string;
	image: string;
	itemId: string;
	name: string;
	quality: string;
	type: string;
	/** Shop value used for the minimum, cents. */
	valueCents: number;
}

/** The parcel the viewer put in. */
export interface SantaOutgoingView {
	/** Delivered after the open window: its recipient never opened it. */
	autoDelivered?: boolean;
	/** The items can still be swapped (until joining closes). */
	canChange: boolean;
	/** Can be taken back entirely (only while it has no recipient). */
	canUnwrap: boolean;
	card: string;
	id: string;
	items: SantaParcelItem[];
	/** The giver kept the gift off the drops feed (#1061). */
	offFeed?: boolean;
	openedAt: string | null;
	paper: SantaPaper;
	/** Set when the parcel came back (event cancelled, nobody to give to, or not deliverable). */
	returnedReason: string | null;
	state: "wrapped" | "opened" | "returned";
	wrappedAt: string;
}

/** The parcel waiting for the viewer. Sealed until they open it. */
export interface SantaIncomingView {
	autoDelivered: boolean;
	canOpen: boolean;
	/** Null until opened. */
	card: string | null;
	id: string;
	/** Null until opened. */
	items: SantaParcelItem[] | null;
	openedAt: string | null;
	paper: SantaPaper;
	/** Null until opened: the Santa stays secret. */
	santa: SantaPerson | null;
	state: "wrapped" | "opened";
}

export interface SantaViewer {
	entry: SantaEntryView | null;
	/** Shown from opening day only. */
	incoming: SantaIncomingView | null;
	outgoing: SantaOutgoingView | null;
	/** The player the viewer gives to: null until opening day. */
	recipient: SantaPerson | null;
	/** Role "mod" or above: the staff panel is shown. */
	staff: boolean;
}

/** GET /api/secret-santa/state, and the answer of every player mutation. */
export interface SantaState {
	/** Null when there is no event this season. */
	event: SantaEventView | null;
	/** Server time, so countdowns do not depend on the device clock. */
	now: string;
	/** Null when signed out. */
	viewer: SantaViewer | null;
}

export interface SantaGiftInput {
	card: string;
	/** Inventory item ids, 1 to SANTA_GIFT_MAX_ITEMS. */
	items: string[];
	/** Keep this gift off the drops feed (#1061). Off by default. */
	offFeed?: boolean;
	paper: SantaPaper;
}

/**
 * One copy in the viewer's inventory as the gift picker shows it (GET
 * /giftable). Every copy is listed: one that cannot go into a gift carries
 * the reason in `blocked` and shows greyed out, never left out.
 */
export interface SantaGiftableItem extends SantaParcelItem {
	/** When the copy came into the inventory, ISO (sort: newest). */
	addedAt?: string;
	/** Why this copy cannot be given, or null when it can. */
	blocked?: string | null;
}

/** GET /giftable: the whole inventory, newest first. */
export interface SantaGiftableList {
	items: SantaGiftableItem[];
	total: number;
}

/** 1 Dec 00:00 UTC of the next event when there is none (the page says when it returns). */
export function nextSantaOpening(now: number): string {
	const year = new Date(now).getUTCFullYear();
	const thisYear = defaultSantaSchedule(year);
	return now < Date.parse(thisYear.signupOpensAt)
		? thisYear.signupOpensAt
		: defaultSantaSchedule(year + 1).signupOpensAt;
}

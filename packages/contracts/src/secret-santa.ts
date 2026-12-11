/**
 * Secret Santa (`/secret-santa`, `/api/secret-santa/*`): limits, stages and
 * the response types the web reads. No imports: client components take the
 * constants from here without pulling zod into the page.
 */

/** Sign-up wish note. */
export const SANTA_WISH_MAX = 280;
/** Item kinds or single items a player says they like. */
export const SANTA_LIKES_MAX = 5;
/** Items in one gift. */
export const SANTA_GIFT_MAX_ITEMS = 5;
/** Card message that travels with the parcel. */
export const SANTA_CARD_MAX = 500;
/** One chat message. */
export const SANTA_CHAT_MAX = 500;
/** Chat messages a player may send per minute. */
export const SANTA_CHAT_PER_MINUTE = 10;
/** Report reason. */
export const SANTA_REPORT_MAX = 1000;

/** Taking part needs this level (10 000 XP on the level curve). */
export const SANTA_MIN_LEVEL = 10;
/** And this many hours played on the Titan servers. */
export const SANTA_MIN_PLAY_HOURS = 10;
/** Fewer confirmed players than this cancels the event. */
export const SANTA_MIN_PLAYERS = 3;
/** A player who was matched and wrapped nothing sits out this many years. */
export const SANTA_BAN_YEARS = 3;
/** Unopened parcels are delivered this many days after opening day. */
export const SANTA_OPEN_DAYS = 30;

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
 * Where the event is. `wrap` starts when confirmation closes (the match job
 * runs then; `matched` on the event says whether it has), `final` when gift
 * submissions close (grinches removed, cycle re-linked; `relinked` says
 * whether that ran), `waiting` when re-matched givers can no longer change
 * their gift.
 */
export const SANTA_STAGES = [
	"upcoming",
	"signup",
	"confirm",
	"wrap",
	"final",
	"waiting",
	"open",
	"done",
	"cancelled",
] as const;
export type SantaStage = (typeof SANTA_STAGES)[number];

/** Every stage time of one event, ISO strings in UTC. */
export interface SantaSchedule {
	/** Confirmation closes; players are matched. */
	confirmClosesAt: string;
	/** Unopened parcels are delivered to their recipients. */
	deliverAt: string;
	/** Re-matched givers can no longer change their gift. */
	finalAt: string;
	/** Gift submissions close; players who wrapped nothing are removed. */
	giftDeadlineAt: string;
	/** Recipients can open their parcel. */
	opensAt: string;
	/** Sign-ups close; the 24 hour confirmation starts. */
	signupClosesAt: string;
	signupOpensAt: string;
}
export const SANTA_SCHEDULE_KEYS = [
	"signupOpensAt",
	"signupClosesAt",
	"confirmClosesAt",
	"giftDeadlineAt",
	"finalAt",
	"opensAt",
	"deliverAt",
] as const satisfies readonly (keyof SantaSchedule)[];
export type SantaScheduleKey = (typeof SANTA_SCHEDULE_KEYS)[number];

export const SANTA_SCHEDULE_LABELS: Record<SantaScheduleKey, string> = {
	confirmClosesAt: "Confirmation closes, players are matched",
	deliverAt: "Unopened parcels are delivered",
	finalAt: "Re-matched gifts are final",
	giftDeadlineAt: "Gift submissions close",
	opensAt: "Parcels can be opened",
	signupClosesAt: "Sign-ups close, confirmation starts",
	signupOpensAt: "Sign-ups open",
};

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * The default schedule of a year, every boundary at 00:00 UTC: sign-ups 1 to
 * 10 Dec, confirmation on 11 Dec, matches on 12 Dec, gifts wrapped by the end
 * of 20 Dec, re-matched gifts final on 23 Dec, opening on 25 Dec.
 */
export function defaultSantaSchedule(year: number): SantaSchedule {
	const dec = (day: number) => Date.UTC(year, 11, day);
	const iso = (ms: number) => new Date(ms).toISOString();
	return {
		confirmClosesAt: iso(dec(12)),
		deliverAt: iso(dec(25) + SANTA_OPEN_DAYS * DAY_MS),
		finalAt: iso(dec(23)),
		giftDeadlineAt: iso(dec(21)),
		opensAt: iso(dec(25)),
		signupClosesAt: iso(dec(11)),
		signupOpensAt: iso(dec(1)),
	};
}

/** The stage a schedule puts an active event in at `now` (ms). */
export function santaStageAt(schedule: SantaSchedule, now: number): SantaStage {
	const at = (key: SantaScheduleKey) => Date.parse(schedule[key]);
	if (now < at("signupOpensAt")) {
		return "upcoming";
	}
	if (now < at("signupClosesAt")) {
		return "signup";
	}
	if (now < at("confirmClosesAt")) {
		return "confirm";
	}
	if (now < at("giftDeadlineAt")) {
		return "wrap";
	}
	if (now < at("finalAt")) {
		return "final";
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
	/** Why the event was cancelled (staff reason or "too few players"). */
	cancelReason: string | null;
	id: string;
	/** Players signed up (before matching) or matched (after). A count, never a list. */
	joinedCount: number;
	/** The match job has run. */
	matched: boolean;
	/** Each item of a gift must be worth more than this (credits, cents). */
	minItemValueCents: number;
	/** The deadline job has run (grinches removed, cycle re-linked). */
	relinked: boolean;
	schedule: SantaSchedule;
	stage: SantaStage;
	year: number;
}

export type SantaLikeKind = "category" | "item";
export interface SantaLike {
	/** Item art, for `item` likes. */
	image: string | null;
	kind: SantaLikeKind;
	/** "Battle Call", or "Rare Wonder Trail". */
	label: string;
	quality: string | null;
	/** A shop category, or a store item id. */
	value: string;
}
export interface SantaLikeInput {
	kind: SantaLikeKind;
	value: string;
}

export type SantaMissingCode =
	| "LEVEL"
	| "HOURS"
	| "BANNED"
	| "GRINCH_BAN"
	| "NO_PROFILE";
export interface SantaMissing {
	code: SantaMissingCode;
	have?: number;
	need?: number;
	/** End of a Secret Santa ban. */
	until?: string;
}
export interface SantaEligibility {
	eligible: boolean;
	missing: SantaMissing[];
}

/**
 * joined → confirmed → matched. `dropped`: did not confirm, no penalty.
 * `grinch`: matched and wrapped nothing. `solo`: the only player who wrapped
 * a gift, so it went back.
 */
export type SantaEntryState =
	| "joined"
	| "confirmed"
	| "dropped"
	| "matched"
	| "grinch"
	| "solo";
export interface SantaEntryView {
	confirmedAt: string | null;
	likes: SantaLike[];
	/** The recipient changed when the cycle was re-linked. */
	rematched: boolean;
	state: SantaEntryState;
	wish: string;
}

/** A named player. `profileHref` is null when the profile is private. */
export interface SantaPerson {
	avatar: string;
	name: string;
	profileHref: string | null;
}
export interface SantaRecipientView extends SantaPerson {
	likes: SantaLike[];
	wish: string;
}

export interface SantaParcelItem {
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

/** The parcel the viewer wrapped. */
export interface SantaOutgoingView {
	/** Can still be changed (and, before the deadline, unwrapped). */
	canChange: boolean;
	/** Can be taken back entirely (only before gift submissions close). */
	canUnwrap: boolean;
	card: string;
	id: string;
	items: SantaParcelItem[];
	openedAt: string | null;
	paper: SantaPaper;
	/** Set when the parcel came back (event cancelled, or nobody to give to). */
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

/** The viewer's side of a thread. */
export type SantaThreadRole = "santa" | "recipient";
export interface SantaThreadRef {
	/** Closed threads are read-only (the pair changed, or the event ended). */
	closed: boolean;
	/** "Your Secret Santa" until the parcel is opened, else a player name. */
	counterpart: string;
	id: string;
	role: SantaThreadRole;
}

export interface SantaViewer {
	/** Active Secret Santa ban, if any. */
	banUntil: string | null;
	eligibility: SantaEligibility;
	entry: SantaEntryView | null;
	incoming: SantaIncomingView | null;
	outgoing: SantaOutgoingView | null;
	/** The player the viewer gives to. */
	recipient: SantaRecipientView | null;
	/** Role "mod" or above: the staff panel is shown. */
	staff: boolean;
	threads: SantaThreadRef[];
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

export interface SantaEntryInput {
	likes: SantaLikeInput[];
	wish: string;
}

export interface SantaGiftInput {
	card: string;
	/** Inventory item ids, 1 to SANTA_GIFT_MAX_ITEMS. */
	items: string[];
	paper: SantaPaper;
}

/** One copy the viewer could put in a gift (GET /giftable). */
export type SantaGiftableItem = SantaParcelItem;

export interface SantaMessage {
	createdAt: string;
	from: SantaThreadRole;
	id: string;
	mine: boolean;
	text: string;
}
export interface SantaThreadView extends SantaThreadRef {
	items: SantaMessage[];
}

/** Compact home band (GET /api/secret-santa/band): null when nothing to say. */
export interface SantaBand {
	/** Next boundary, ISO. */
	at: string | null;
	stage: SantaStage;
	/** "Sign-ups close", "Confirm by", … (the web adds the countdown). */
	text: string;
}

/**
 * Birthday gifts between friends (`/api/birthday-gifts/*`): limits, wrap
 * papers and the response types the web reads. A friend is a mutual follow
 * at least `FRIEND_MIN_AGE_DAYS` old (@hype/contracts/friends). On a
 * friend's birthday, and for `BIRTHDAY_GIFT_WINDOW_DAYS` days after it, a
 * player may wrap ONE gift for them: inventory items a trade offer could
 * carry. Items only: no credits, gems or other currency, and no gift cards,
 * passes or EXP packs (they stand in for currency). A gift moves items from
 * one account to another, so it passes the same transfer checks a trade
 * does. The receiver unwraps it whenever they like; a gift never expires.
 * Type imports only: client components take the constants from here without
 * pulling zod in.
 */
import type { ItemCopyView } from "./item-copy";

/** Days after the birthday (in the receiver's time zone) a gift can still be sent. */
export const BIRTHDAY_GIFT_WINDOW_DAYS = 7;
/** Items in one gift (well under the trade offer's per-side cap of 200). */
export const BIRTHDAY_GIFT_MAX_ITEMS = 10;
/** The note that travels with the gift. */
export const BIRTHDAY_GIFT_NOTE_MAX = 140;
/** Gifts one player may send per hour. */
export const BIRTHDAY_GIFT_SENDS_PER_HOUR = 10;
/** Unwraps one player may do per minute. */
export const BIRTHDAY_GIFT_OPENS_PER_MINUTE = 30;
/** Copies per page of the "pick items" list. */
export const BIRTHDAY_GIFTABLE_PAGE = 24;
/**
 * The largest page of that list. The gift page reads the whole inventory for
 * its picker: 5 reads for 5,000 copies, not 50.
 */
export const BIRTHDAY_GIFTABLE_MAX = 1000;

/**
 * Wrapping papers (cosmetic only), the Designer's final ids, in picker order.
 * `party` is the default. Secret Santa's papers are its own list.
 */
export const BIRTHDAY_WRAPS = [
	"party",
	"kraft",
	"confetti",
	"stripes",
] as const;
export type BirthdayWrap = (typeof BIRTHDAY_WRAPS)[number];

export const BIRTHDAY_WRAP_LABELS: Record<BirthdayWrap, string> = {
	confetti: "Confetti",
	kraft: "Brown paper",
	party: "Party night",
	stripes: "Candy stripe",
};

/** The paper of a gift sent without one, and of an id this build does not know. */
export const DEFAULT_BIRTHDAY_WRAP: BirthdayWrap = "party";

/**
 * A stored or received wrap id as one of `BIRTHDAY_WRAPS`. An id that is not
 * one (a former paper, or one from a newer build) reads as the default paper.
 */
export function knownWrap(wrap: string | null | undefined): BirthdayWrap {
	return (BIRTHDAY_WRAPS as readonly string[]).includes(wrap ?? "")
		? (wrap as BirthdayWrap)
		: DEFAULT_BIRTHDAY_WRAP;
}

export const BIRTHDAY_GIFT_STATES = ["wrapped", "opened", "returned"] as const;
export type BirthdayGiftState = (typeof BIRTHDAY_GIFT_STATES)[number];

/** Why a gift went back to its sender. */
export const BIRTHDAY_GIFT_RETURN_REASONS = ["account_gone", "staff"] as const;
export type BirthdayGiftReturnReason =
	(typeof BIRTHDAY_GIFT_RETURN_REASONS)[number];

/** Notification types (category `items`). */
export const BIRTHDAY_NOTICE_TYPES = [
	"birthday.alert",
	"birthday.gift_received",
	"birthday.gift_opened",
	"birthday.titan_gift",
	"birthday.hat",
] as const;
export type BirthdayNoticeType = (typeof BIRTHDAY_NOTICE_TYPES)[number];

/** A player as gifts show them. */
export interface BirthdayGiftPerson {
	avatar: string;
	name: string;
	steamId: string;
}

/** One item copy in a gift (or one the sender could give), with its details. */
export interface BirthdayGiftItem extends ItemCopyView {
	/** The inventory copy. */
	id: string;
	image: string;
	/** The catalogue item. */
	itemId: string;
	name: string;
	quality: string;
	type: string;
}

/** What is inside a gift: inventory items, nothing else. */
export interface BirthdayGiftContents {
	items: BirthdayGiftItem[];
}

/** A gift as its sender or its receiver sees it. */
export interface BirthdayGift {
	/**
	 * What is inside. Null for the receiver while it is wrapped: the
	 * surprise is kept until they unwrap it.
	 */
	contents: BirthdayGiftContents | null;
	createdAt: string;
	from: BirthdayGiftPerson;
	id: string;
	note: string;
	openedAt: string | null;
	returnedAt: string | null;
	state: BirthdayGiftState;
	to: BirthdayGiftPerson;
	wrap: BirthdayWrap;
}

/** A friend whose birthday it is (or was, within the gift window). */
export interface BirthdayFriend extends BirthdayGiftPerson {
	/** Day and month only: a year is never stored or sent. */
	birthday: { day: number; month: number };
	/** True on the birthday itself (their time zone). */
	birthdayToday: boolean;
	/** False once a gift was sent this birthday, or when they cannot receive. */
	canSend: boolean;
	/** Days left to send after today (0 = today is the last day). */
	daysLeft: number;
	nameColor: string | null;
	/** A gift from the viewer is already on its way this birthday. */
	sent: boolean;
}

/** GET /api/birthday-gifts/friends. */
export interface BirthdayFriendList {
	items: BirthdayFriend[];
}

/** One copy in the "pick items" list, with why it cannot go when it cannot. */
export interface BirthdayGiftableItem extends BirthdayGiftItem {
	/** Null when it can go into a gift. */
	blocked: string | null;
}

/** POST /api/birthday-gifts body. */
export interface BirthdayGiftInput {
	/** Inventory copy ids, 1 to BIRTHDAY_GIFT_MAX_ITEMS. */
	items: string[];
	note?: string;
	/** Keep this gift off the drops feed (#1061). Off by default. */
	offFeed?: boolean;
	/** The receiver's SteamID64. */
	to: string;
	wrap: BirthdayWrap;
}

/** POST /api/birthday-gifts and POST /api/birthday-gifts/:id/open. */
export interface BirthdayGiftResult {
	gift: BirthdayGift;
}

/** Staff log row (GET /api/birthday-gifts/admin/gifts). */
export interface BirthdayGiftLogRow extends BirthdayGift {
	returnedReason: BirthdayGiftReturnReason | null;
}

/**
 * GET /api/birthday-gifts/received and /sent, newest first. Pass
 * `nextCursor` as `?cursor=` for the next page.
 */
export interface BirthdayGiftList {
	items: BirthdayGift[];
	nextCursor: string | null;
}

/** GET /api/birthday-gifts/giftable: the sender's copies, newest first. */
export interface BirthdayGiftablePage {
	items: BirthdayGiftableItem[];
	limit: number;
	page: number;
	pages: number;
	total: number;
}

/** Payload of the birthday notifications (`payload` of the row). */
export interface BirthdayNoticePayload {
	/** The gift (received and opened notices). */
	giftId?: string;
	href: string;
	/** Whose birthday it is (alert) or who sent the gift (received). */
	steamId?: string;
	wrap?: BirthdayWrap;
}

/** Where the send flow lives (no shop, no real money). */
export const birthdayGiftPath = (steamId: string): string =>
	`/inventory/gift?to=${encodeURIComponent(steamId)}`;

/** The sender's own gifts page (the send flow with the sent list). */
export const BIRTHDAY_SENT_PATH = "/inventory/gift";

/** Where a receiver unwraps a present: their own profile birthday banner. */
export const birthdayPresentPath = (
	ownSteamId: string,
	giftId: string
): string =>
	`/u/${encodeURIComponent(ownSteamId)}?present=${encodeURIComponent(giftId)}`;

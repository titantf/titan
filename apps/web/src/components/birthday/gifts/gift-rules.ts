/**
 * The send form's own checks and wording (bun-tested, React-free). The
 * server checks everything again; these only catch what the form can see
 * before a request: nothing picked, too many items, a note that is too long.
 * A gift holds inventory items only.
 */
import {
	BIRTHDAY_GIFT_MAX_ITEMS,
	BIRTHDAY_GIFT_NOTE_MAX,
	type BirthdayGiftContents,
	type BirthdayGiftInput,
	type BirthdayWrap,
} from "@hype/contracts/birthday-gifts";

import { ApiError, errorMessage } from "@/lib/api-client";
import { countLabel } from "@/lib/format";

/** What the form holds before it becomes a request. */
export interface GiftDraft {
	/** Inventory copy ids. */
	items: string[];
	note: string;
	wrap: BirthdayWrap;
}

export interface GiftDraftProblems {
	items?: string;
	note?: string;
}

/** Why the draft cannot be sent yet, per field (empty when it can). */
export function draftProblems(draft: GiftDraft): GiftDraftProblems {
	const problems: GiftDraftProblems = {};
	if (draft.items.length === 0) {
		problems.items = "Pick at least one item.";
	} else if (draft.items.length > BIRTHDAY_GIFT_MAX_ITEMS) {
		problems.items = `A gift holds at most ${BIRTHDAY_GIFT_MAX_ITEMS} items.`;
	}
	if (draft.note.length > BIRTHDAY_GIFT_NOTE_MAX) {
		problems.note = `Keep the note to ${BIRTHDAY_GIFT_NOTE_MAX} characters.`;
	}
	return problems;
}

/** The request body for a valid draft, or null while it has problems. */
export function giftInput(
	to: string,
	draft: GiftDraft
): BirthdayGiftInput | null {
	if (Object.keys(draftProblems(draft)).length > 0) {
		return null;
	}
	const note = draft.note.trim();
	return {
		items: draft.items,
		to,
		wrap: draft.wrap,
		...(note ? { note } : {}),
	};
}

/** "1 item", "3 items". */
export function contentsSummary(contents: BirthdayGiftContents): string {
	return countLabel(contents.items.length, "item");
}

/**
 * Plain words for the send and open errors the player can act on. Codes
 * whose server message names the item (ITEM_LOCKED, ITEM_NOT_GIFTABLE) keep
 * the server's message.
 */
const GIFT_ERRORS: Record<string, string> = {
	ALREADY_SENT: "You already sent this friend a gift for this birthday.",
	BANNED: "Your account cannot trade or send gifts right now.",
	FRIEND_TOO_NEW:
		"You became friends too recently. Gifts open up once you have followed each other for a few days.",
	ITEM_UNAVAILABLE: "One of the items is no longer in your inventory.",
	NO_BIRTHDAY: "This player has not set a birthday.",
	NOT_BIRTHDAY: "Their birthday window has closed.",
	NOT_FRIENDS: "You can only send gifts to friends (players you both follow).",
	PARTNER_BANNED:
		"The other player cannot trade right now, so the gift cannot move. Nothing was taken.",
	PLAYER_NOT_FOUND: "That player could not be found.",
	RATE_LIMITED: "You are sending gifts too fast. Wait a moment and try again.",
	SELF: "You cannot send a gift to yourself.",
};

/** The message to show for a failed send or unwrap. */
export function giftErrorText(error: unknown): string {
	if (error instanceof ApiError && GIFT_ERRORS[error.code]) {
		return GIFT_ERRORS[error.code] as string;
	}
	return errorMessage(error, "Something went wrong. Please try again.");
}

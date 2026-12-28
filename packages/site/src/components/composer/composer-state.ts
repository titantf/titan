/*
 * The floating reply bar's state without React (unit-tested): whether the
 * bar is open (the reply box) or folded (the "Reply to …" pill), whether a
 * draft is waiting in it, and how the last reply went. The reply text itself
 * stays with the comment list that sends it (social/comments.tsx,
 * forum/reply-composer.tsx); the bar only hears "draft", "sending", "sent" and
 * "failed". Search is not here: it lives in the header (#487).
 */

import { plainPlayerName } from "@hype/contracts/colour-codes";

export type ReplyStatus = "idle" | "sending" | "error";

export interface ComposerState {
	/** Why the last reply did not go through (status "error"). */
	error: string | null;
	/** The comment list has words, pictures or a reply target in its box. */
	hasDraft: boolean;
	/** The reply box is out; folded, the bar is the "Reply to …" pill. */
	open: boolean;
	status: ReplyStatus;
}

export type ComposerAction =
	/** The pill was tapped. */
	| { type: "open" }
	/** Focus left an empty box, or Escape: back to the pill. */
	| { type: "close" }
	/** A comment's Reply (or the post's comment button): open, focused. */
	| { type: "reply" }
	/** The comment list's box gained or lost its draft. */
	| { type: "draft"; has: boolean }
	/** The reply is on its way. */
	| { type: "submit" }
	| { type: "sent" }
	| { type: "failed"; error: string }
	/** The draft changed: an old error no longer applies. */
	| { type: "edit" };

export const initialComposer = (): ComposerState => ({
	error: null,
	hasDraft: false,
	open: false,
	status: "idle",
});

/** The box may fold to the pill: nothing in it, nothing on its way or wrong. */
export const canFold = (state: ComposerState): boolean =>
	!state.hasDraft && state.status === "idle";

export function composerReducer(
	state: ComposerState,
	action: ComposerAction
): ComposerState {
	switch (action.type) {
		case "open":
		case "reply":
			return state.open ? state : { ...state, open: true };
		case "close":
			return state.open && canFold(state) ? { ...state, open: false } : state;
		case "draft":
			return state.hasDraft === action.has
				? state
				: { ...state, hasDraft: action.has };
		case "submit":
			return { ...state, error: null, status: "sending" };
		case "sent":
			// Posted: the bar folds back to the pill, as in Threads, unless the
			// next reply was started meanwhile.
			return {
				...state,
				error: null,
				open: state.open && state.hasDraft,
				status: "idle",
			};
		case "failed":
			// The error belongs to the reply: open the box to show it there.
			return { ...state, error: action.error, open: true, status: "error" };
		case "edit":
			return state.status === "error"
				? { ...state, error: null, status: "idle" }
				: state;
		default:
			return state;
	}
}

/**
 * Whether a draft may be sent now: not while one is on its way, not empty,
 * not over the limit. The reason comes back for the bar to show.
 */
export function replyCheck(
	state: ComposerState,
	draft: string,
	maxLength: number
): { ok: true } | { ok: false; reason: string } {
	if (state.status === "sending") {
		return { ok: false, reason: "Your reply is still being posted." };
	}
	if (!draft.trim()) {
		return { ok: false, reason: "Write a reply first." };
	}
	if (draft.length > maxLength) {
		return {
			ok: false,
			reason: `Replies are at most ${maxLength.toLocaleString("en")} characters.`,
		};
	}
	return { ok: true };
}

/** The pill's words: "Reply to Name…", or "Reply…" without a name. */
export const replyPrompt = (name: string | null | undefined): string => {
	const who = plainPlayerName(name);
	return who ? `Reply to ${who}…` : "Reply…";
};

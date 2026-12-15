/*
 * The floating composer's state without React (unit-tested): which mode the
 * bar is in (Reply or Search), the search words and whether their results
 * drawer is open, and how the last reply went. The reply text itself stays
 * with the comment list that sends it (social/comments.tsx,
 * forum/comments.tsx); the bar only hears "sending", "sent" and "failed".
 */
import { SEARCH_MAX, searchReady } from "@/components/core/site-search";

export type ComposerMode = "reply" | "search";
export type ReplyStatus = "idle" | "sending" | "error";

export interface ComposerState {
	/** Why the last reply did not go through (status "error"). */
	error: string | null;
	mode: ComposerMode;
	/** The search box's words, as typed. */
	query: string;
	/** Whether this page takes replies here (else the bar only searches). */
	replyable: boolean;
	/** The search results drawer is open. */
	resultsOpen: boolean;
	status: ReplyStatus;
}

export type ComposerAction =
	| { type: "mode"; mode: ComposerMode }
	| { type: "query"; query: string }
	| { type: "closeResults" }
	/** A comment's Reply (or the post's comment button): back to Reply. */
	| { type: "reply" }
	/** The reply is on its way. */
	| { type: "submit" }
	| { type: "sent" }
	| { type: "failed"; error: string }
	/** The draft changed: an old error no longer applies. */
	| { type: "edit" };

export function initialComposer(replyable: boolean): ComposerState {
	return {
		error: null,
		mode: replyable ? "reply" : "search",
		query: "",
		replyable,
		resultsOpen: false,
		status: "idle",
	};
}

export function composerReducer(
	state: ComposerState,
	action: ComposerAction
): ComposerState {
	switch (action.type) {
		case "mode": {
			if (action.mode === state.mode) {
				return state;
			}
			if (action.mode === "reply" && !state.replyable) {
				return state;
			}
			// Back to Search shows the results of the words still in the box.
			return {
				...state,
				mode: action.mode,
				resultsOpen:
					action.mode === "search" && searchReady(state.query.trim()),
			};
		}
		case "query": {
			const query = action.query.slice(0, SEARCH_MAX);
			return { ...state, query, resultsOpen: searchReady(query.trim()) };
		}
		case "closeResults":
			return state.resultsOpen ? { ...state, resultsOpen: false } : state;
		case "reply":
			return state.replyable
				? { ...state, mode: "reply", resultsOpen: false }
				: state;
		case "submit":
			return { ...state, error: null, status: "sending" };
		case "sent":
			return { ...state, error: null, status: "idle" };
		case "failed":
			// The error belongs to the reply: show it there, whatever mode is up.
			return {
				...state,
				error: action.error,
				mode: state.replyable ? "reply" : state.mode,
				resultsOpen: state.replyable ? false : state.resultsOpen,
				status: "error",
			};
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

/** The full results page for the words in the box. */
export const searchPageHref = (query: string): string => {
	const q = query.trim();
	return q ? `/search?q=${encodeURIComponent(q)}` : "/search";
};

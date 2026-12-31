// The birthday gift being put together, kept in this tab for its sender and
// friend, so a Back or Forward visit finds it.

import type { BirthdayGiftableItem } from "@hype/contracts/birthday-gifts";

import { draftKey } from "@/lib/form-draft";

import type { GiftDraft } from "../gift-rules";

export interface SavedDraft {
	draft: GiftDraft;
	picked: BirthdayGiftableItem[];
}

const FORM = "birthday-gift";

/** What `viewer` (a user id) picked and wrote for the friend `to`. */
export function loadDraft(viewer: string, to: string): SavedDraft | null {
	const key = draftKey(FORM, viewer, to);
	if (!key) {
		return null;
	}
	try {
		const raw = window.sessionStorage.getItem(key);
		const saved = raw ? (JSON.parse(raw) as Partial<SavedDraft> | null) : null;
		return saved?.draft && Array.isArray(saved.draft.items) && saved.picked
			? { draft: saved.draft, picked: saved.picked }
			: null;
	} catch {
		return null;
	}
}

/** Keeps the draft; null forgets it. */
export function saveDraft(
	viewer: string,
	to: string,
	saved: SavedDraft | null
): void {
	const key = draftKey(FORM, viewer, to);
	if (!key) {
		return;
	}
	try {
		if (saved) {
			window.sessionStorage.setItem(key, JSON.stringify(saved));
		} else {
			window.sessionStorage.removeItem(key);
		}
	} catch {
		// Storage off (private mode): the draft lives in this page view only.
	}
}

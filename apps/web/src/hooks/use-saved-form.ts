"use client";

import { useState } from "react";

import { followSaved, storedMeanwhile } from "@/lib/edit-conflict";

/**
 * A settings form on a page that reads its settings again while it is open
 * (#5850). `settings` is the newest version the page has: without typed
 * changes the form follows it, with them everything typed stays. `draftOf`
 * gives the fields as typed. To start over, mount it with another key.
 */
export function useSavedForm<T extends object, D extends object>(
	settings: T,
	draftOf: (settings: T) => D
) {
	const [base, setBase] = useState(settings);
	const [draft, setDraft] = useState(() => draftOf(settings));
	const [read, setRead] = useState(settings);
	const dirty = JSON.stringify(draft) !== JSON.stringify(draftOf(base));

	if (read !== settings) {
		setRead(settings);
		if (!dirty) {
			setBase(settings);
			setDraft(draftOf(settings));
		}
	}

	const follow = (from: D, to: T) => {
		setBase(to);
		setDraft((typed) => followSaved(typed, from, draftOf(to)));
	};

	return {
		/** What the form started from: a save sends it as `seen`. */
		base,
		dirty,
		draft,
		/** A save that failed: when somebody else was faster, start from theirs. */
		refused: (error: unknown) => {
			const stored = storedMeanwhile<T>(error);
			if (stored) {
				follow(draftOf(base), { ...base, ...stored });
			}
		},
		/** `sent` is saved, as `next`. What was typed since then stays. */
		saved: (sent: D, next: T) => follow(sent, next),
		setDraft,
	};
}

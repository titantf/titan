// The one design a visitor without Titan+ works on: it stays on the device
// (#1783) and moves to their account when they have Titan+. Each account has
// its own; one made signed out goes to the first account that opens the page.
import { isKnownPiece } from "@hype/contracts/flair-catalog";
import { cleanLook } from "@hype/contracts/theme-look";

import { DESIGN_NAME_MAX } from "./design-model";
import type { DraftBody } from "./draft-keeper";

const KEY = "titan-theme-draft";

export interface LocalDraft extends DraftBody {
	/** The kept design it changes, for a member whose Titan+ ended. */
	id: string | null;
}

/** What was stored, or null when it is not a whole design. */
export function parseLocalDraft(text: string | null): LocalDraft | null {
	try {
		const raw = JSON.parse(text ?? "null") as Partial<LocalDraft> | null;
		const look = cleanLook(raw?.look, isKnownPiece);
		const name = typeof raw?.name === "string" ? raw.name.trim() : "";
		return look && name
			? {
					id: typeof raw?.id === "string" ? raw.id : null,
					look,
					name: name.slice(0, DESIGN_NAME_MAX),
				}
			: null;
	} catch {
		return null;
	}
}

/** `owner`: the account's id, null when signed out. */
const keyOf = (owner: string | null) => (owner ? `${KEY}:${owner}` : KEY);

function read(owner: string | null): LocalDraft | null {
	try {
		return parseLocalDraft(window.localStorage.getItem(keyOf(owner)));
	} catch {
		// A private window may have no storage.
		return null;
	}
}

/** Keeps the design on the device; false when there is no room for it. */
export function writeLocalDraft(
	owner: string | null,
	draft: LocalDraft | null
): boolean {
	try {
		if (draft) {
			window.localStorage.setItem(keyOf(owner), JSON.stringify(draft));
		} else {
			window.localStorage.removeItem(keyOf(owner));
		}
		return true;
	} catch {
		return false;
	}
}

/** The design kept for `owner`, or the signed-out one, theirs from now on. */
export function readLocalDraft(owner: string | null): LocalDraft | null {
	const own = read(owner);
	if (own || owner === null) {
		return own;
	}
	const signedOut = read(null);
	if (signedOut && writeLocalDraft(owner, signedOut)) {
		writeLocalDraft(null, null);
	}
	return signedOut;
}

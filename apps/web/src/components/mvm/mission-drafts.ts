"use client";

// The Mission Maker's drafts (#919), kept in this browser like the HUD
// builder's layout: every change is saved at once, so a reload or a closed
// tab loses nothing. A draft saved to the titan.tf account, or opened from a
// share link, remembers which saved mission it is, so Save writes over the
// player's own and copies someone else's. Every open tab writes the same list,
// so a tab adds its own changes to what the others stored (openDraftStore).

import type {
	MissionCreation,
	Visibility,
} from "@hype/contracts/tf2-creations/index";

import { type Mission, newId, newMission } from "@/lib/mvm/mission";

/** The saved mission a draft came from or was last saved as. */
export interface DraftRemote {
	owner: MissionCreation["Summary"]["owner"];
	/** When it was saved or opened: a draft edited later has unsaved changes. */
	savedAt: number;
	slug: string;
	/** Marks what the account held then; older drafts don't have it. */
	version?: string;
	visibility: Visibility;
}

export interface Draft {
	id: string;
	mission: Mission;
	remote?: DraftRemote;
	updatedAt: number;
}

const KEY = "titan:mvm-mission-drafts";
const ACTIVE_KEY = "titan:mvm-mission-active";

/** Enough of a mission's shape to trust a stored draft. */
function isDraft(value: unknown): value is Draft {
	if (!value || typeof value !== "object") {
		return false;
	}
	const draft = value as Partial<Draft>;
	const mission = draft.mission as Partial<Mission> | undefined;
	return (
		typeof draft.id === "string" &&
		typeof draft.updatedAt === "number" &&
		mission?.schema === 1 &&
		typeof mission.name === "string" &&
		Array.isArray(mission.waves) &&
		Array.isArray(mission.missions)
	);
}

function isRemote(value: unknown): value is DraftRemote {
	const remote = value as Partial<DraftRemote> | undefined;
	return (
		typeof remote?.slug === "string" &&
		typeof remote.savedAt === "number" &&
		typeof remote.visibility === "string" &&
		typeof remote.owner?.id === "string"
	);
}

/** A stored link that no longer reads is dropped; the draft stays. */
const withValidRemote = (draft: Draft): Draft => {
	if (draft.remote === undefined || isRemote(draft.remote)) {
		return draft;
	}
	const { remote: _gone, ...rest } = draft;
	return rest;
};

/** What the browser stores now; null when it stores nothing we can read. */
function storedText(): string | null {
	try {
		return window.localStorage.getItem(KEY);
	} catch {
		return null;
	}
}

/** The drafts of a stored text, newest first; null when it is no list. */
function readDrafts(text: string | null): Draft[] | null {
	try {
		const parsed: unknown = JSON.parse(text ?? "null");
		return Array.isArray(parsed)
			? parsed
					.filter(isDraft)
					.map(withValidRemote)
					.sort((a, b) => b.updatedAt - a.updatedAt)
			: null;
	} catch {
		return null;
	}
}

const sameVersion = (a: Draft, b: Draft): boolean =>
	a.updatedAt === b.updatedAt &&
	a.remote?.slug === b.remote?.slug &&
	a.remote?.savedAt === b.remote?.savedAt &&
	a.remote?.visibility === b.remote?.visibility;

/** The one to keep of a draft that this tab and the storage both have. */
function newerDraft(mine: Draft, stored: Draft, before?: Draft): Draft {
	if (sameVersion(mine, stored) || (before && sameVersion(stored, before))) {
		return mine;
	}
	if (before && sameVersion(mine, before)) {
		return stored;
	}
	return stored.updatedAt > mine.updatedAt ? stored : mine;
}

/**
 * This tab's drafts with what other tabs did since `before`, the list this tab
 * last read or wrote: their new drafts and changes come in, and what one side
 * deleted goes unless the other side changed it in the meantime.
 */
export function mergeDrafts(
	before: readonly Draft[],
	mine: readonly Draft[],
	stored: readonly Draft[]
): Draft[] {
	const beforeById = new Map(before.map((draft) => [draft.id, draft]));
	const storedById = new Map(stored.map((draft) => [draft.id, draft]));
	const mineIds = new Set(mine.map((draft) => draft.id));
	const untouched = (draft: Draft): boolean => {
		const known = beforeById.get(draft.id);
		return known !== undefined && sameVersion(draft, known);
	};
	return [
		...mine.flatMap((draft) => {
			const other = storedById.get(draft.id);
			if (other) {
				return [newerDraft(draft, other, beforeById.get(draft.id))];
			}
			return untouched(draft) ? [] : [draft];
		}),
		...stored.filter((draft) => !(mineIds.has(draft.id) || untouched(draft))),
	];
}

export interface DraftStore {
	/** This tab's drafts with what the other tabs changed; writes nothing. */
	read: (mine: Draft[]) => Draft[];
	/** Stores the drafts; `kept` is false in a private window or a full storage. */
	save: (mine: Draft[]) => { drafts: Draft[]; kept: boolean };
	/** The drafts that were stored when this tab opened. */
	stored: Draft[];
}

/** One tab's way to the stored drafts: it knows what it last saw there. */
export function openDraftStore(): DraftStore {
	let text = storedText();
	const stored = readDrafts(text) ?? [];
	let before = stored;
	const read = (mine: Draft[]): Draft[] => {
		const now = storedText();
		if (now === text) {
			return mine;
		}
		// Nothing there any more: the browser's data was cleared, not a draft.
		const others = readDrafts(now);
		const merged = others ? mergeDrafts(before, mine, others) : mine;
		text = now;
		before = others ?? [];
		return merged;
	};
	const save = (mine: Draft[]) => {
		const drafts = read(mine);
		const next = JSON.stringify(drafts);
		try {
			window.localStorage.setItem(KEY, next);
		} catch {
			return { drafts, kept: false };
		}
		text = next;
		before = drafts;
		return { drafts, kept: true };
	};
	return { read, save, stored };
}

/** Calls `listener` when another tab stored drafts; returns the way to stop. */
export function onDraftsStored(listener: () => void): () => void {
	const onStorage = (event: StorageEvent) => {
		if (event.key === KEY) {
			listener();
		}
	};
	window.addEventListener("storage", onStorage);
	return () => window.removeEventListener("storage", onStorage);
}

export function loadActiveId(): string | null {
	try {
		return window.localStorage.getItem(ACTIVE_KEY);
	} catch {
		return null;
	}
}

export function saveActiveId(id: string): void {
	try {
		window.localStorage.setItem(ACTIVE_KEY, id);
	} catch {
		// Nothing kept: the newest draft opens next time.
	}
}

export const newDraft = (
	mission: Mission = newMission(),
	remote?: DraftRemote
): Draft => ({
	id: newId(),
	mission,
	...(remote ? { remote } : {}),
	updatedAt: Date.now(),
});

/** Changed since it was last saved to (or opened from) the account. */
export const hasUnsavedChanges = (draft: Draft): boolean =>
	draft.remote !== undefined && draft.updatedAt > draft.remote.savedAt;

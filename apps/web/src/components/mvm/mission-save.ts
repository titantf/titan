"use client";

// Saves a Mission Maker draft to the titan.tf account (#919). It never saves
// over what another device saved since, never fails for good because the saved
// mission is gone, and never leaves a copy behind that the draft knows
// nothing of.
import type { Visibility } from "@hype/contracts/tf2-creations/index";

import { ApiError } from "@/lib/api-client";
import {
	createMission,
	forkMission,
	getMission,
	updateMission,
} from "@/lib/tf2/missions";

import {
	type MissionDetail,
	type MissionPayload,
	missionPayload,
	missionVersion,
} from "./mission-account";
import { type Draft, hasUnsavedChanges } from "./mission-drafts";

/** The requests of a save, so a test can answer them. */
const ACCOUNT = { createMission, forkMission, getMission, updateMission };

export const SAVED_TEXT = {
	/** Another device changed it: the draft became a mission of its own. */
	apart:
		"This mission was changed somewhere else since you opened it here, so your draft is now a mission of its own. Both are in Missions.",
	changed: "Changes saved to your account.",
	copied: "Copy saved to your missions.",
	created: "Saved to your missions.",
	/** The saved one was deleted: the draft became a new one. */
	remade:
		"The saved mission was deleted, so your draft is now a new one in Missions.",
} as const;

export interface SavedDraft {
	as: keyof typeof SAVED_TEXT;
	detail: MissionDetail;
}

export interface DraftSave {
	draft: Draft;
	/** Someone else's mission is copied, but not the draft's changes yet. */
	onCopied: (copy: MissionDetail) => void;
	viewerId: string;
	visibility: Visibility;
}

/** The answer, or null when the mission is deleted or private by now. */
async function unlessGone<T>(answer: Promise<T>): Promise<T | null> {
	try {
		return await answer;
	} catch (error) {
		if (error instanceof ApiError && error.status === 404) {
			return null;
		}
		throw error;
	}
}

/** Sends a draft whose file is written already. */
export async function sendDraft(
	{ draft, onCopied, viewerId, visibility }: DraftSave,
	payload: MissionPayload,
	account: typeof ACCOUNT = ACCOUNT
): Promise<SavedDraft> {
	const { remote } = draft;
	const name = draft.mission.name.trim();
	const body = { name, payload, visibility };
	const saveNew = async (as: SavedDraft["as"]): Promise<SavedDraft> => ({
		as,
		detail: await account.createMission(body),
	});
	if (!remote) {
		return saveNew("created");
	}
	const version = missionVersion(body);

	if (remote.owner.id === viewerId) {
		const now = await unlessGone(account.getMission(remote.slug));
		if (!now) {
			return saveNew("remade");
		}
		const known = [remote.version, version].includes(missionVersion(now));
		if (remote.version && !known) {
			return saveNew("apart");
		}
		const detail = await unlessGone(account.updateMission(remote.slug, body));
		return detail ? { as: "changed", detail } : saveNew("remade");
	}

	const copy = await unlessGone(
		account.forkMission(remote.slug, { name, visibility })
	);
	if (!copy) {
		return saveNew("copied");
	}
	if (!hasUnsavedChanges(draft) && missionVersion(copy) === version) {
		return { as: "copied", detail: copy };
	}
	onCopied(copy);
	return {
		as: "copied",
		detail: await account.updateMission(copy.slug, { payload }),
	};
}

/**
 * Saves over the player's own mission, copies someone else's (with what the
 * draft holds on top), or saves a new one.
 */
export async function saveDraft(save: DraftSave): Promise<SavedDraft> {
	// Loaded on demand: it reads the whole catalog, which the page loads late.
	const { withNeededRafmod } = await import("@/lib/mvm/rafmod-need");
	return sendDraft(save, missionPayload(withNeededRafmod(save.draft.mission)));
}

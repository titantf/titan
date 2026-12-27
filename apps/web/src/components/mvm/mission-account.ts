"use client";

// Missions on the titan.tf account (#919): what a draft sends when it is
// saved, how a saved mission becomes a draft again, what a refused save
// says, and the lists of the Missions dialog. A saved mission keeps the .pop
// file itself, so what comes back is exactly what the Download button gives.

import {
	MISSION_MAP_PATTERN,
	type MissionCreation,
	NAME_MAX_LENGTH,
	type Tf2CreationErrorCode,
	type Visibility,
} from "@hype/contracts/tf2-creations/index";
import {
	MISSION_POP_MAX_LENGTH,
	missionContract,
} from "@hype/contracts/tf2-creations/mission";
import {
	type InfiniteData,
	useInfiniteQuery,
	useQueryClient,
} from "@tanstack/react-query";

import { ApiError } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import type { Mission } from "@/lib/mvm/mission";
import { exportPop } from "@/lib/mvm/pop-export";
import { importPop } from "@/lib/mvm/pop-import";
import {
	browseMissions,
	createMission,
	forkMission,
	myMissions,
	updateMission,
} from "@/lib/tf2/missions";

import {
	type Draft,
	type DraftRemote,
	hasUnsavedChanges,
} from "./mission-drafts";

export type MissionDetail = MissionCreation["Detail"];
export type MissionSummary = MissionCreation["Summary"];
type MissionPage = MissionCreation["Page"];
type MissionPayload = MissionCreation["Payload"];

/** What the account keeps of a draft: the .pop file and its list preview. */
export function missionPayload(mission: Mission): MissionPayload {
	return {
		map: mission.map.trim(),
		needsRafmod: mission.needsRafmod,
		pop: exportPop(mission),
		schemaVersion: 1,
		waves: mission.waves.length,
	};
}

const BYTES = new TextEncoder();

/** Why the account can't take this mission as it is, or null when it can. */
export function saveProblem(
	name: string,
	payload: MissionPayload
): string | null {
	if (!name) {
		return "Give the mission a name first.";
	}
	if (name.length > NAME_MAX_LENGTH) {
		return `Keep the name to ${NAME_MAX_LENGTH} characters.`;
	}
	if (!MISSION_MAP_PATTERN.test(payload.map)) {
		return "Set the map to a map name like mvm_decoy first.";
	}
	const size = BYTES.encode(JSON.stringify({ name, payload })).length;
	if (
		payload.pop.length > MISSION_POP_MAX_LENGTH ||
		size > missionContract.limits.maxRequestBytes - 1024
	) {
		return "This mission is too big to save to the account. Download its .pop file instead.";
	}
	return null;
}

/** A saved mission as a draft's mission, or why its file can't be read. */
export function detailMission(
	detail: MissionDetail
): { mission: Mission; ok: true } | { error: string; ok: false } {
	const read = importPop(detail.payload.pop, { map: detail.payload.map });
	if (!read.ok) {
		return read;
	}
	const mission: Mission = {
		...read.mission,
		map: detail.payload.map,
		name: detail.name,
		needsRafmod: read.mission.needsRafmod || detail.payload.needsRafmod,
	};
	return { mission, ok: true };
}

/** The link a draft keeps to a saved mission, saved or opened at `savedAt`. */
export const remoteOf = (
	detail: MissionDetail,
	savedAt: number
): DraftRemote => ({
	owner: detail.owner,
	savedAt,
	slug: detail.slug,
	visibility: detail.visibility,
});

/** The address that opens a saved mission in the Mission Maker. */
export const missionHref = (slug: string) =>
	`/studio/missions?m=${encodeURIComponent(slug)}`;

/**
 * Saves over the player's own mission, copies someone else's (with what was
 * changed since it was opened on top), or saves a new one.
 */
export async function saveDraft(
	draft: Draft,
	viewerId: string,
	visibility: Visibility
): Promise<MissionDetail> {
	const name = draft.mission.name.trim();
	// Loaded on demand: it reads the whole catalog, which the page loads late.
	const { withNeededRafmod } = await import("@/lib/mvm/rafmod-need");
	const payload = missionPayload(withNeededRafmod(draft.mission));
	const { remote } = draft;
	if (remote && remote.owner.id === viewerId) {
		return updateMission(remote.slug, { name, payload, visibility });
	}
	if (remote) {
		const copy = await forkMission(remote.slug, { name, visibility });
		return hasUnsavedChanges(draft)
			? updateMission(copy.slug, { payload })
			: copy;
	}
	return createMission({ name, payload, visibility });
}

const TEXT: Partial<Readonly<Record<Tf2CreationErrorCode, string>>> = {
	CREATION_QUOTA_EXCEEDED:
		"You have as many missions as one account can keep. Delete one in Missions, then save again.",
	NAME_NOT_ALLOWED: "That name can't be shown here. Pick another one.",
};

export function missionErrorText(error: unknown): string {
	if (error instanceof ApiError) {
		const text = (TEXT as Record<string, string | undefined>)[error.code];
		if (text) {
			return text;
		}
		if (error.status === 401) {
			return "Sign in with Steam first.";
		}
		if (error.status === 404) {
			return "That mission is private or gone.";
		}
		if (error.status === 413) {
			return "This mission is too big to save to the account. Download its .pop file instead.";
		}
	}
	return errorMessage(error, "That didn't go through. Try again.");
}

const MISSIONS_KEY = ["tf2", "missions"] as const;
const FIRST_PAGE = null as string | null;
const nextCursor = (page: MissionPage) => page.nextCursor;

/** Every row of the pages loaded so far. */
export function pageItems(
	data: InfiniteData<MissionPage> | undefined
): MissionSummary[] {
	return data?.pages.flatMap((page) => page.items) ?? [];
}

/** The missions the viewer saved, private ones included. */
export function useMyMissions(enabled: boolean) {
	return useInfiniteQuery({
		enabled,
		getNextPageParam: nextCursor,
		initialPageParam: FIRST_PAGE,
		queryFn: ({ pageParam }) => myMissions(pageParam ?? undefined),
		queryKey: [...MISSIONS_KEY, "mine"],
	});
}

/** Everyone's public missions, newest first. */
export function usePublicMissions(enabled: boolean) {
	return useInfiniteQuery({
		enabled,
		getNextPageParam: nextCursor,
		initialPageParam: FIRST_PAGE,
		queryFn: ({ pageParam }) =>
			browseMissions({ cursor: pageParam ?? undefined, sort: "new" }),
		queryKey: [...MISSIONS_KEY, "public"],
	});
}

/** Every list is stale after a mission is saved, changed or deleted. */
export function useRefreshMissions() {
	const queryClient = useQueryClient();
	return () => queryClient.invalidateQueries({ queryKey: MISSIONS_KEY });
}

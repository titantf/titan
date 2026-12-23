// A copy of a Workshop mission in the Mission Maker (titantf/titan#1531):
// `/studio/missions?copy=<workshop id>` opens it as a new mission that is not
// saved yet. The maker decides whether players may copy it.
import type { WorkshopMissionCopy } from "@hype/contracts/workshop";

import { ApiError, api } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import type { Mission } from "@/lib/mvm/mission";
import { importPop } from "@/lib/mvm/pop-import";

/** The address key of the Workshop mission to copy. */
export const COPY_KEY = "copy";
const WORKSHOP_ID = /^[a-f0-9]{24}$/i;

/** The Workshop mission the address asks a copy of, if its id is one. */
export function copyIdIn(search: string): string | null {
	const id = new URLSearchParams(search).get(COPY_KEY);
	return id && WORKSHOP_ID.test(id) ? id : null;
}

export const missionCopyHref = (id: string) =>
	`/studio/missions?${COPY_KEY}=${encodeURIComponent(id)}`;

export const getMissionCopy = (id: string) =>
	api.get<WorkshopMissionCopy>(
		`/api/workshop/submissions/${encodeURIComponent(id)}/mission-copy`
	);

/** The copy as a mission of its own, or why its file can't be read. */
export function copiedMission({
	map,
	name,
	pop,
}: WorkshopMissionCopy):
	| { mission: Mission; ok: true }
	| { error: string; ok: false } {
	const read = importPop(pop, { map });
	if (!read.ok) {
		return read;
	}
	return { mission: { ...read.mission, map, name }, ok: true };
}

export const needsSignIn = (error: unknown): boolean =>
	error instanceof ApiError && error.status === 401;

/** Asking again gives the same answer, so the address lets go of the copy. */
export const isFinal = (error: unknown): boolean =>
	error instanceof ApiError && [400, 403, 404].includes(error.status);

export function copyErrorText(error: unknown): string {
	if (error instanceof ApiError) {
		if (error.status === 401) {
			return "Sign in with Steam to open a copy of this mission.";
		}
		if (error.status === 403) {
			return "The maker of this mission does not allow copies.";
		}
		if (error.status === 404) {
			return "That mission is not in the Workshop any more.";
		}
		return errorMessage(error);
	}
	return "The copy didn't open. Reload the page to try again.";
}

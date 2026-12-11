// Saved TF2 loadouts on titan.tf's API (`/api/tf2/creations/loadouts`, the
// routes in apps/server/src/routes/tf2-creations/routes.ts). Every loadout
// screen reads and writes through these calls and nothing else; the bodies
// and answers are the shared contract's, so the server checks them again.

import type {
	BrowseSort,
	Loadout,
	SaveState,
	TfClass,
} from "@hype/contracts/tf2-creations/index";
import {
	loadoutContract,
	TF2_CREATIONS_API_PATH,
} from "@hype/contracts/tf2-creations/index";

import { api } from "@/lib/api-client";

export const LOADOUTS_API_PATH = `${TF2_CREATIONS_API_PATH}/${loadoutContract.path}`;

const one = (slug: string) =>
	`${LOADOUTS_API_PATH}/${encodeURIComponent(slug)}`;

export interface BrowseLoadoutsQuery {
	class?: TfClass;
	cursor?: string;
	sort?: BrowseSort;
}

/** Public loadouts, newest or most saved first, one class or all. */
export function browseLoadouts(
	query: BrowseLoadoutsQuery
): Promise<Loadout["Page"]> {
	return api.get<Loadout["Page"]>(LOADOUTS_API_PATH, {
		class: query.class,
		cursor: query.cursor,
		sort: query.sort,
	});
}

/** The signed-in player's own loadouts, last edited first. */
export function myLoadouts(cursor?: string): Promise<Loadout["Page"]> {
	return api.get<Loadout["Page"]>(`${LOADOUTS_API_PATH}/mine`, { cursor });
}

/** Other players' loadouts the signed-in player saved, last saved first. */
export function savedLoadouts(cursor?: string): Promise<Loadout["Page"]> {
	return api.get<Loadout["Page"]>(`${LOADOUTS_API_PATH}/saved`, { cursor });
}

/** One loadout by its share slug; a private one answers 404 to others. */
export function getLoadout(slug: string): Promise<Loadout["Detail"]> {
	return api.get<Loadout["Detail"]>(one(slug));
}

export function createLoadout(
	input: Loadout["CreateInput"]
): Promise<Loadout["Detail"]> {
	return api.post<Loadout["Detail"]>(LOADOUTS_API_PATH, input);
}

export function updateLoadout(
	slug: string,
	input: Loadout["UpdateInput"]
): Promise<Loadout["Detail"]> {
	return api.patch<Loadout["Detail"]>(one(slug), input);
}

export async function deleteLoadout(slug: string): Promise<void> {
	await api.delete<undefined>(one(slug));
}

/** Adds someone else's loadout to my saved list, or takes it off. */
export function setLoadoutSaved(
	slug: string,
	saved: boolean
): Promise<SaveState> {
	const path = `${one(slug)}/save`;
	return saved ? api.put<SaveState>(path) : api.delete<SaveState>(path);
}

/** Copies a loadout I can read into my own list. */
export function forkLoadout(
	slug: string,
	input: Loadout["ForkInput"]
): Promise<Loadout["Detail"]> {
	return api.post<Loadout["Detail"]>(`${one(slug)}/fork`, input);
}

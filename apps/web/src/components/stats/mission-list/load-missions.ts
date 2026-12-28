// The first page of the MvM missions (#4160), read on the server. Imports
// next/headers through lib/api: server components only.
import type { MissionList } from "@hype/contracts/mission-list";

import { apiGet, apiGetPublic } from "@/lib/api";
import type { PageSearchParams } from "@/lib/search-query";

import {
	type MissionListState,
	missionListApi,
	missionListQuery,
	parseMissionList,
} from "./url-state";

/** Seconds Next may reuse the list that everybody sees. */
const REVALIDATE = 60;

export interface MissionListData {
	/** Absent when it could not be read: the browser asks again. */
	first?: MissionList;
	state: MissionListState;
	/** The player of the list; `null` for the one that everybody sees. */
	user: string | null;
}

async function loadFor(
	params: PageSearchParams,
	user: string | null
): Promise<MissionListData> {
	const state = parseMissionList(params, user !== null);
	const path = missionListApi(user);
	const query = missionListQuery(state);
	try {
		const first = user
			? await apiGet<MissionList>(path, query)
			: await apiGetPublic<MissionList>(path, query, {
					revalidate: REVALIDATE,
				});
		return { first, state, user };
	} catch {
		return { state, user };
	}
}

/** With the viewer's progress; without it when that cannot be read. */
export async function loadMissions(
	params: PageSearchParams,
	steamId: string | null
): Promise<MissionListData> {
	const own = steamId ? await loadFor(params, steamId) : null;
	return own?.first ? own : loadFor(params, null);
}

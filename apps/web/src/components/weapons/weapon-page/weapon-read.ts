// What the page of one weapon (#4586) reads on the server. Imports
// next/headers through lib/api: server components only.
import type {
	WeaponDexPage,
	WeaponRobotsResponse,
} from "@hype/contracts/weapons/dex";
import { cache } from "react";

import { ApiError, apiGetPublic } from "@/lib/api";

import {
	type RobotFilters,
	robotsApi,
	robotsQuery,
	weaponApi,
} from "./robot-filters";

/** Seconds Next may reuse an answer: it is the same for everybody. */
const REVALIDATE = 60;
/** No weapon has this name, or it is the name of another answer of the API. */
const UNKNOWN = new Set([400, 401, 403, 404]);

/** Null when there is no such weapon; any other failure is the error page's. */
export const loadWeapon = cache(
	async (slug: string): Promise<WeaponDexPage | null> => {
		try {
			const weapon = await apiGetPublic<WeaponDexPage>(
				weaponApi(slug),
				{},
				{ revalidate: REVALIDATE }
			);
			// "missions" and the like are other answers of the same API.
			return weapon.slug === slug ? weapon : null;
		} catch (error) {
			if (error instanceof ApiError && UNKNOWN.has(error.status)) {
				return null;
			}
			throw error;
		}
	}
);

/** The first page of its robots; null when it failed, the browser asks again. */
export const loadWeaponRobots = (
	slug: string,
	filters: RobotFilters
): Promise<WeaponRobotsResponse | null> =>
	apiGetPublic<WeaponRobotsResponse>(robotsApi(slug), robotsQuery(filters), {
		revalidate: REVALIDATE,
	}).catch(() => null);

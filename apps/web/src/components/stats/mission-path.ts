import type { Route } from "next";

import { listHref } from "@/lib/search-query";

// The address alone, apart from mission-times.ts: a kept weapon links to its
// mission from every item page, which needs none of the records' code.

/** Every MvM mission, with its record and your progress (#1443, #4160). */
export const MISSIONS_PATH = "/missions";

/** The records of one mission, with nothing filtered. */
export const missionPath = (id: string): Route =>
	`${MISSIONS_PATH}/${encodeURIComponent(id)}` as Route;

/** The missions of a map with their records; `!times` in the game opens it. */
export const missionMapHref = (map: string): Route =>
	listHref(MISSIONS_PATH, { map: map.toLowerCase() }) as Route;

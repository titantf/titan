// Whether the API's switches let guilds, factions, item history and the
// server list answer (one source of truth: the server's featureOn and its
// game server registry, read through GET /api/core/flags/switches).
// Server components, the root layout's query seed and the sitemap ask here
// before they link to a switched section; client components (the nav) read
// the same endpoint through hooks/use-feature-switches.ts. A failed read
// hides every switched section, the way the server fails closed
// (switchesFrom).
import type { FeatureSwitches } from "@hype/contracts/feature-switches";
import { switchesFrom } from "@hype/contracts/feature-switches";
import { cache } from "react";

import { apiGetPublic } from "./api";

/** The switches, shared through Next's data cache like the other public reads. */
export const getFeatureSwitches = cache(
	(): Promise<FeatureSwitches> => switchesFrom(apiGetPublic)
);

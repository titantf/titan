// The Defeat the 7 Legends hunt (components/legends/legends-hunt-gate.ts),
// read once per request on the server through the site's public read,
// cached 10 seconds so the health bars stay close to live.
import type { LegendsHunt } from "@hype/contracts/legends-hunt";
import { cache } from "react";

import { legendsHuntFrom } from "@/components/legends/legends-hunt-gate";

import { apiGetPublic } from "./api";

/** The hunt while GET /api/legends answers it open, else null. */
export const getLegendsHunt = cache(
	(): Promise<LegendsHunt | null> =>
		legendsHuntFrom((path) =>
			apiGetPublic<unknown>(path, {}, { revalidate: 10 })
		)
);

// Whether the festive contracts are on offer (components/legends/
// festive-gate.ts), read once per request on the server through the site's
// public read, cached 30 seconds like the feature switches.
import { cache } from "react";

import { festiveOpenFrom } from "@/components/legends/festive-gate";

import { apiGetPublic } from "./api";

/** True while GET /api/christmas/contracts answers `open: true`. */
export const getFestiveOpen = cache(
	(): Promise<boolean> =>
		festiveOpenFrom((path) =>
			apiGetPublic<unknown>(path, {}, { revalidate: 30 })
		)
);

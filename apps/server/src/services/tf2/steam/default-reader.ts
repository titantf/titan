// The server's own Steam reader: Steam's real API, the key from
// TF2_STEAM_WEB_API_KEY (its own key, apart from STEAM_API_KEY of sign-in and
// from the trade bot's), and the call budget counted in MongoDB so every
// server process shares it. Built on first use; tests put a reader on a fake
// Steam in its place.

import { ENV } from "../../../env.server";
import { hitMongo } from "../../../lib/rate-limit";
import { createSteamBudget } from "./budget";
import type { SteamReader } from "./reader";
import { createSteamReader } from "./reader";
import { createSteamWebApi } from "./web-api";

let reader: SteamReader | null = null;

export function defaultSteamReader(): SteamReader {
	reader ??= createSteamReader({
		api: createSteamWebApi({ key: () => ENV.TF2_STEAM_WEB_API_KEY }),
		budget: createSteamBudget({ hit: hitMongo }),
	});
	return reader;
}

/** TEST ONLY: reads go through `next` (null builds the real one again). */
export function setDefaultSteamReader(next: SteamReader | null): void {
	reader = next;
}

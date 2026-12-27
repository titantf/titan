// Work package: chat — extra scheduled jobs owned by this package (append here).
//
// None needed: the legacy chat scope had no cron. tools/convert.php (one-off
// SteamID → Steam3 rewrite of weddings_*) is subsumed by the migration, which
// converts every steamid to SteamID64. Emote delete windows are checked on
// request.
import type { Job } from "./types";

export const chatJobs: Job[] = [];

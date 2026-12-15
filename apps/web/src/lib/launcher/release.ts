import { cache } from "react";

import { ENV } from "@/env";
import { log } from "@/lib/evlog";

import { type LauncherProblem, launcherReleaseReader } from "./load";

const ACTIONS: Record<LauncherProblem["source"], string> = {
	feed: "launcher.feed_unavailable",
	installer: "launcher.installer_unavailable",
	sidecar: "launcher.sha256_unavailable",
};

/**
 * The published Titan Desktop release, or null while there is none (or the
 * feed is broken): then the promo does not render. Server components only.
 * The reads are `no-store` and the per-process memo is their only cache, so
 * /servers and /downloads see the same load. A page that shows it sets
 * `revalidate` to LAUNCHER_FEED_REVALIDATE_SECONDS itself (a render served
 * from the memo makes no fetch, so the fetch cannot set the page's
 * interval). Logs carry origin and path only, never a query string.
 */
export const getLauncherRelease = cache(
	launcherReleaseReader({
		base: ENV.DOWNLOADS_PUBLIC_URL,
		warn: ({ detail, reason, source, url }) =>
			log.warn({ action: ACTIONS[source], detail, reason, url }),
	})
);

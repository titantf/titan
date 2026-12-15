import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { getFeatureFlags } from "@/lib/feature-flags";

/** Where /hud sends visitors while the builder is off: the page with our HUDs. */
const OFF_TARGET = "/downloads";

/**
 * The HUD builder while the `hudBuilder` flag is on; a 307 to the downloads
 * while it is off (no HUD files on the server), so the page never shows a
 * builder that cannot build and an old link never ends on a 404. Temporary on
 * purpose: the same link opens the builder once the flag is on.
 */
export default async function HudLayout({ children }: { children: ReactNode }) {
	if (!(await getFeatureFlags()).hudBuilder) {
		redirect(OFF_TARGET);
	}
	return children;
}

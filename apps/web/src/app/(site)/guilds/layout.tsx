import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { getFeatureSwitches } from "@/lib/feature-switches";

/** Where the guild pages send visitors while guilds are switched off. */
const OFF_TARGET = "/leaderboards";

/**
 * /guilds and every page below it while the API serves guilds; a 307 to the
 * leaderboards while it does not, so an old link (or /factions, which comes
 * here) never ends on a 404. Temporary on purpose: no browser remembers it,
 * and the same links open the guild pages again once the switch is on. It
 * sits in a layout, outside the pages' loading boundary, so the redirect is a
 * real HTTP redirect.
 */
export default async function GuildsLayout({
	children,
}: {
	children: ReactNode;
}) {
	if (!(await getFeatureSwitches()).guilds) {
		redirect(OFF_TARGET);
	}
	return children;
}

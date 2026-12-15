import type { Metadata } from "next";

import type { HomeResponse } from "@/components/core/types";
import { Landing } from "@/components/landing/landing";
import type { LandingReads } from "@/components/landing/landing-reads";
import type { BrowserResponse } from "@/components/servers/types";
import { Timeline } from "@/components/social/timeline";
import { apiGet, apiGetOrNull } from "@/lib/api";
import { getFeatureFlags } from "@/lib/feature-flags";
import { getFeatureSwitches } from "@/lib/feature-switches";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: { absolute: "Titan" } };

/** The landing's API reads (components/landing/landing-reads.ts). */
const LANDING_READS: LandingReads = {
	home: () => apiGetOrNull<HomeResponse>("/api/core/home"),
	servers: () => apiGet<BrowserResponse>("/api/servers"),
	switches: getFeatureSwitches,
};

/** Home: the timeline when signed in, the landing page for everyone else. */
export default async function HomePage() {
	const me = await getMe();
	if (me) {
		return <Timeline variant="home" />;
	}
	const flags = await getFeatureFlags();
	return <Landing arcade={flags.arcade} reads={LANDING_READS} />;
}

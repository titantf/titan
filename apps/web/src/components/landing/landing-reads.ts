// What the front page reads from the API, with the reads passed in (the home
// page passes the site's API reads and getFeatureSwitches), so the landing is
// tested without module mocks.
import type { FeatureSwitches } from "@hype/contracts/feature-switches";

import type { HomeResponse } from "@/components/core/types";
import type { BrowserResponse } from "@/components/servers/types";

export interface LandingReads {
	/** The home counters (null when the API has none). */
	home: () => Promise<HomeResponse | null>;
	/** The server browser's list. */
	servers: () => Promise<BrowserResponse>;
	/** The API's feature switches; a failed read already answers all off. */
	switches: () => Promise<FeatureSwitches>;
}

/** The front page: its reads, and whether the casino and arcade are on. */
export interface LandingProps {
	/** The `arcade` kill switch: off leaves the "Risk it" chapter out. */
	arcade?: boolean;
	reads: LandingReads;
}

export interface LandingData {
	home: HomeResponse | null;
	servers: BrowserResponse | null;
	switches: FeatureSwitches;
}

async function orNull<T>(read: () => Promise<T | null>): Promise<T | null> {
	try {
		return await read();
	} catch {
		return null;
	}
}

/**
 * Every read at once. A failed home or server read is null, so the hero
 * leaves the figure out and the live board says no server is reporting.
 */
export async function readLanding(reads: LandingReads): Promise<LandingData> {
	const [home, servers, switches] = await Promise.all([
		orNull(reads.home),
		orNull(reads.servers),
		reads.switches(),
	]);
	return { home, servers, switches };
}

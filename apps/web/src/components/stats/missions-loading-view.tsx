"use client";

import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";

import { MissionMapHeader } from "./mission-map-header";

/**
 * What the MvM records show while they load. A loading.tsx does not get the
 * address, and one map's missions (?map=) have a top of their own: without
 * this they opened as "MvM records" and the title changed after a moment.
 */
export function MissionsLoadingView({
	cards,
	overview,
}: {
	/** The missions of one map, under its name. */
	cards: ReactNode;
	overview: ReactNode;
}) {
	const map = useSearchParams().get("map");
	if (!map) {
		return overview;
	}
	return (
		<>
			<MissionMapHeader map={map} />
			{cards}
		</>
	);
}

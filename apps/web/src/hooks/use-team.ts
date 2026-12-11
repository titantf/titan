"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { Team } from "@/lib/team";
import {
	DEFAULT_TEAM,
	parseTeam,
	TEAM_COOKIE,
	TEAM_COOKIE_MAX_AGE,
	teamAttribute,
} from "@/lib/team";

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

const readTeam = () => parseTeam(document.documentElement.dataset.team);
const serverTeam = () => DEFAULT_TEAM;

/**
 * The viewer's team theme and its setter. <html data-team> is the source of
 * truth (the server sets it from the cookie); the setter updates it at once
 * and writes the cookie for the next page load.
 */
export function useTeam() {
	const team = useSyncExternalStore(subscribe, readTeam, serverTeam);
	const setTeam = useCallback((next: Team) => {
		const attribute = teamAttribute(next);
		if (attribute) {
			document.documentElement.dataset.team = attribute;
		} else {
			delete document.documentElement.dataset.team;
		}
		// biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is not in every supported browser yet.
		document.cookie = `${TEAM_COOKIE}=${next}; path=/; max-age=${TEAM_COOKIE_MAX_AGE}; samesite=lax`;
		for (const listener of listeners) {
			listener();
		}
	}, []);
	return { setTeam, team };
}

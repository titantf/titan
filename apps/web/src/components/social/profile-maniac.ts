import type { PlayerTitles } from "@hype/contracts/titles";

/** The titles behind a profile's Maniac card (#779); null when the read fails. */
export function maniacTitlesOf(
	steamId: string,
	read: (path: string) => Promise<PlayerTitles | null>
): Promise<PlayerTitles | null> {
	return read(`/api/titles/players/${steamId}`).catch(() => null);
}

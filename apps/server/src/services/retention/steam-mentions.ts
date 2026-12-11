// SteamIDs written into free text (report forms, ticket messages, replies):
// SteamID64 (also inside steamcommunity.com/profiles/ links), Steam3 and
// Steam2, all returned as SteamID64 strings.
import { tryToSteamId64 } from "@hype/db/lib/steamid";

const MENTION_RE = /\b7656119\d{10}\b|\[U:1:\d+\]|\bSTEAM_[0-5]:[01]:\d+\b/giu;

/** Every SteamID written in `text`, as unique SteamID64 strings. */
export function steamIdsIn(text: string): string[] {
	const found = new Set<string>();
	for (const match of text.matchAll(MENTION_RE)) {
		const id = tryToSteamId64(match[0]);
		if (id) {
			found.add(id);
		}
	}
	return [...found];
}

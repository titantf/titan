// What staff typed into the player picker, read before any search runs
// (unit-tested in player-query.test.ts). The server does the real lookup:
// GET /api/admin/users?q= understands names, every SteamID format and
// steamcommunity.com links. This only tells staff what it will look for.
import { parsePlayerQuery } from "@hype/contracts/tf2-player-query";

/** Names need this many characters before a search runs; IDs and links don't. */
export const MIN_NAME_LENGTH = 2;

// BigInt() calls, not 123n literals: the web build targets ES2017.
const STEAMID64_BASE = BigInt("76561197960265728");
const MAX_ACCOUNT_ID = BigInt(0xff_ff_ff_ff);
const TWO = BigInt(2);
const ZERO = BigInt(0);
const STEAM2 = /^STEAM_[0-5]:([01]):(\d{1,10})$/i;
const STEAM3 = /^\[?U:1:(\d{1,10})\]?$/i;
const STEAM64 = /^7656\d{13}$/;

/**
 * A SteamID typed in a format a person would paste (STEAM_0:1:123,
 * [U:1:246] or a 17-digit 7656… id) as a SteamID64, else null. A short bare
 * number is read as a name here, not as an account id.
 */
export function steamId64Of(text: string): string | null {
	const value = text.trim();
	let account: bigint | null = null;
	const steam2 = STEAM2.exec(value);
	const steam3 = STEAM3.exec(value);
	if (steam2) {
		account = BigInt(steam2[2] ?? "0") * TWO + BigInt(steam2[1] ?? "0");
	} else if (steam3) {
		account = BigInt(steam3[1] ?? "0");
	} else if (STEAM64.test(value)) {
		account = BigInt(value) - STEAMID64_BASE;
	}
	if (account === null || account < ZERO || account > MAX_ACCOUNT_ID) {
		return null;
	}
	return (STEAMID64_BASE + account).toString();
}

export type PlayerQueryKind =
	"steam-id" | "profile-link" | "vanity-link" | "name";

export interface PlayerQueryRead {
	/** One quiet line under the box: what the search will look for. */
	hint: string;
	kind: PlayerQueryKind;
	/** True when the text is enough to search for. */
	searchable: boolean;
	/** The SteamID64 when the text holds one (any format, or a /profiles/ link). */
	steamId: string | null;
}

/**
 * Reads a player query: a SteamID in any format, a steamcommunity.com
 * /profiles/ or /id/ link, or a name. Empty text and links to other sites
 * give null.
 */
export function readPlayerQuery(text: string): PlayerQueryRead | null {
	const q = text.trim();
	if (!q) {
		return null;
	}
	const steamId = steamId64Of(q);
	if (steamId) {
		return {
			hint: `SteamID ${steamId}`,
			kind: "steam-id",
			searchable: true,
			steamId,
		};
	}
	const ref = parsePlayerQuery(q);
	if (!ref) {
		return null;
	}
	if (ref.kind === "steam-id") {
		return {
			hint: `Steam profile ${ref.steamId}`,
			kind: ref.fromLink ? "profile-link" : "steam-id",
			searchable: true,
			steamId: ref.steamId,
		};
	}
	if (ref.kind === "vanity") {
		return {
			hint: `Steam link steamcommunity.com/id/${ref.vanity}`,
			kind: "vanity-link",
			searchable: true,
			steamId: null,
		};
	}
	const searchable = ref.name.length >= MIN_NAME_LENGTH;
	return {
		hint: searchable
			? `Names starting with "${ref.name}"`
			: `Type at least ${MIN_NAME_LENGTH} characters`,
		kind: "name",
		searchable,
		steamId: null,
	};
}

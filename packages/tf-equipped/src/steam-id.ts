// Steam ids and profile references: a SteamID64, a steamcommunity.com profile
// link, or a custom (vanity) profile name.

import { z } from "zod";

// BigInt() calls, not 123n literals: the web app type checks for ES2018 (BigInt literals need ES2020).
/** SteamID64 of the first individual account: universe 1, type 1, instance 1. */
const INDIVIDUAL_BASE = BigInt("76561197960265728");
/** Account numbers are 32 bits; 0 is no account. */
const ACCOUNT_MAX = BigInt(0xff_ff_ff_ff);
const NO_ACCOUNT = BigInt(0);
const STEAM_ID64 = /^\d{17}$/u;
/** What Steam allows in a custom profile URL. */
const VANITY_NAME = /^[\w-]{2,32}$/u;
const PROFILE_LINK =
	/^(?:[Hh][Tt][Tt][Pp][Ss]?:\/\/)?(?:[Ww][Ww][Ww]\.)?[Ss][Tt][Ee][Aa][Mm][Cc][Oo][Mm][Mm][Uu][Nn][Ii][Tt][Yy]\.[Cc][Oo][Mm]\/(?<kind>[Ii][Dd]|[Pp][Rr][Oo][Ff][Ii][Ll][Ee][Ss])\/(?<value>[^/?#]+)(?:[/?#].*)?$/u;

/** Longest profile input read; a profile link with a long path still fits. */
export const PROFILE_INPUT_MAX = 200;

/** True for the SteamID64 of an individual Steam account. */
export function isSteamId64(value: string): boolean {
	if (!STEAM_ID64.test(value)) {
		return false;
	}
	const account = BigInt(value) - INDIVIDUAL_BASE;
	return account > NO_ACCOUNT && account <= ACCOUNT_MAX;
}

export const steamId64Schema = z
	.string()
	.refine(isSteamId64, "Not the SteamID64 of a Steam account");

export type ProfileRef =
	| { kind: "steam-id"; steamId: string }
	| { kind: "vanity"; vanity: string };

function fromSteamId(value: string): ProfileRef | null {
	return isSteamId64(value) ? { kind: "steam-id", steamId: value } : null;
}

function fromVanity(value: string): ProfileRef | null {
	return VANITY_NAME.test(value) ? { kind: "vanity", vanity: value } : null;
}

/**
 * Reads a profile as a player would paste it: a steamcommunity.com link
 * (/id/<name> or /profiles/<SteamID64>, with or without https:// and
 * trailing path), a bare SteamID64, or a bare custom profile name. Null when
 * it is none of those.
 */
export function parseProfile(input: string): ProfileRef | null {
	const text = input.trim();
	if (text.length === 0 || text.length > PROFILE_INPUT_MAX) {
		return null;
	}
	const link = PROFILE_LINK.exec(text);
	if (link) {
		const [, kind = "", value = ""] = link;
		return kind.toLowerCase() === "profiles"
			? fromSteamId(value)
			: fromVanity(value);
	}
	return fromSteamId(text) ?? fromVanity(text);
}

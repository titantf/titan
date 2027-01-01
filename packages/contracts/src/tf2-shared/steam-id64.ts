// Reads a SteamID64 without zod, for client bundles (`./ids` has the schema).

/**
 * The SteamID64 of account id 0 in the public universe, the same constant as
 * STEAMID64_BASE in @hype/db/lib/steamid (contracts cannot import the db
 * package, which depends on them).
 */
// BigInt() calls, not literals: apps/web compiles for ES2017.
const STEAM_ID64_BASE = BigInt("76561197960265728");
const MAX_ACCOUNT_ID = BigInt(0xff_ff_ff_ff);
/**
 * How one is written: 76561197960265729 to 76561202255233023. Accounts made
 * since account 2,039,734,272 start with 7656120, not 7656119 (#6680).
 */
export const STEAM_ID64_RE = /^7656(?:119\d|120[0-2])\d{9}$/;

/** Whether this is the SteamID64 of an individual account: account id 1 and up. */
export function isSteamId64(value: string): boolean {
	if (!STEAM_ID64_RE.test(value)) {
		return false;
	}
	const accountId = BigInt(value) - STEAM_ID64_BASE;
	return accountId > BigInt(0) && accountId <= MAX_ACCOUNT_ID;
}

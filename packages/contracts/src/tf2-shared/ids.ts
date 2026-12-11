// The ids every TF2 contract (creations, trading board, Steam reads) takes:
// database ids and Steam ids. Written once here so the areas cannot drift.

import { z } from "zod";

/** A MongoDB ObjectId as the server writes it: 24 lowercase hex digits. */
export const objectIdSchema = z
	.string()
	.regex(/^[0-9a-f]{24}$/u, "Not an object id");

/**
 * The SteamID64 of account id 0 in the public universe, the same constant as
 * STEAMID64_BASE in @hype/db/lib/steamid (contracts cannot import the db
 * package, which depends on them).
 */
// BigInt() calls, not literals: apps/web compiles for ES2018 (BigInt literals need ES2020).
const STEAM_ID64_BASE = BigInt("76561197960265728");
const MAX_ACCOUNT_ID = BigInt(0xff_ff_ff_ff);

/** A SteamID64 of an individual account: account id 1 and up. */
export const steamId64Schema = z
	.string()
	// abort: zod runs later checks after a failed one unless told not to, and
	// the account id check below needs digits.
	.regex(/^7656119\d{10}$/u, { abort: true, error: "Not a SteamID64" })
	.refine((value) => {
		const accountId = BigInt(value) - STEAM_ID64_BASE;
		return accountId > BigInt(0) && accountId <= MAX_ACCOUNT_ID;
	}, "Not a SteamID64 in the public universe");

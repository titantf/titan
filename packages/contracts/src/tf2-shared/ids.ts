// The ids every TF2 contract (creations, trading board, Steam reads) takes:
// database ids and Steam ids. Written once here so the areas cannot drift.

import { z } from "zod";

import { isSteamId64, STEAM_ID64_RE } from "./steam-id64";

/** A MongoDB ObjectId as the server writes it: 24 lowercase hex digits. */
export const objectIdSchema = z
	.string()
	.regex(/^[0-9a-f]{24}$/, "Not an object id");

/** A SteamID64 of an individual account: account id 1 and up. */
export const steamId64Schema = z
	.string()
	// abort: zod runs later checks after a failed one unless told not to, and
	// the account id check below needs digits.
	.regex(STEAM_ID64_RE, { abort: true, error: "Not a SteamID64" })
	.refine(isSteamId64, "Not a SteamID64 in the public universe");

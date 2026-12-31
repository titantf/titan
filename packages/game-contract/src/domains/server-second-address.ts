// Domain contract: server-admin, who gets the second download address
// (titantf/titan#3421).
//
//   POST /server/second-address   titan-server (joinhelp.sp)
//
// A player whose game cannot reach our download host is dropped once, then
// gets the files from another host (#1690). A server sends the list it has and
// the answer is the list of all servers, so the player is dropped on one of
// them only. A key is a number made from the player's address or from their
// account, so a player whose address changes is known too. Official servers only.
import { z } from "zod";

/** A player is forgotten this long after the last join. USED_LATELY_KEEP of the plugin, in hours. */
export const SECOND_ADDRESS_DAYS = 14;
/** The most one message carries, the latest first. SECOND_ADDRESS_MOST in joinhelp.sp. */
export const SECOND_ADDRESS_MAX = 500;

const SecondAddressMark = z.object({
	/** Unix seconds: the drop that showed it, or the last join with it. */
	at: z.number().int().positive(),
	key: z.string().regex(/^[0-9a-f]{8}$/),
});

export const SecondAddressBody = z
	.object({ keys: z.array(SecondAddressMark).max(SECOND_ADDRESS_MAX) })
	.strict();
export type SecondAddressBody = z.infer<typeof SecondAddressBody>;

export const SecondAddressResponse = z.object({
	keys: z.array(SecondAddressMark),
});
export type SecondAddressResponse = z.infer<typeof SecondAddressResponse>;

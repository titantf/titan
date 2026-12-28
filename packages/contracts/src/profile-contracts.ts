// The Contracts tab of a profile (#3638,
// GET /api/social/profiles/:steamId/contracts): what the player works on and
// what they finished, for everyone who may see it. Read only: the hub
// (./contracts-hub.ts) is where a player takes, claims and drops theirs.
import { z } from "zod";

import { HubContractSchema, HubGroupSchema } from "./contracts-hub";

export const profileContractsSchema = z.object({
	/** Contracts, quests and campaigns: running, done, and the latest claimed. */
	contracts: z.array(HubContractSchema),
	/** Today's team contracts the player has added to. */
	groups: z.array(HubGroupSchema),
	/** The player hides this tab: only they and moderators get this answer. */
	hidden: z.boolean(),
	/** The server clock when this was built. Countdowns start from it. */
	now: z.string(),
});
export type ProfileContracts = z.infer<typeof profileContractsSchema>;

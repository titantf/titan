import { mongoose } from "@hype/db";

import { type AppContext, currentProfile, currentUser } from "../../lib/http";
import type { PartyPlayer } from "../../services/servers/party/rules";

/** The signed-in player as the party services take them. */
export const partyPlayerOf = (c: AppContext): PartyPlayer => ({
	steamId: currentProfile(c).steamId,
	userId: new mongoose.Types.ObjectId(currentUser(c).id),
});

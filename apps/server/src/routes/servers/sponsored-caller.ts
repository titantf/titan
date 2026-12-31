// Who asks for something of a sponsored server (./sponsored,
// ./sponsored-maps), and what they may do there. Read on every request.
import type { Context } from "hono";

import { type AppEnv, currentUser } from "../../lib/http";
import { staffActorOf } from "../../lib/staff-audit";
import { confirmQuiet } from "../../lib/staff-gate";
import {
	type SponsorCaller,
	sponsoredAccess,
} from "../../services/servers/sponsored/access";
import { sponsorLog } from "../../services/servers/sponsored/changes";

/** The signed-in person: the SteamID is the one of their own profile. */
export const callerOf = (c: Context<AppEnv>): SponsorCaller => ({
	id: currentUser(c).id,
	role: currentUser(c).role,
	steamId: c.get("profile")?.steamId || null,
});

/**
 * The caller's rights on this server and the log of what they do; or 404. Root
 * on somebody else's server needs the same recent second step as for a change
 * in the admin panel.
 */
export async function manage(c: Context<AppEnv>, serverId: string) {
	const access = await sponsoredAccess(callerOf(c), serverId);
	if (access.role === "root") {
		confirmQuiet(c);
	}
	return { access, log: sponsorLog(staffActorOf(c), access) };
}

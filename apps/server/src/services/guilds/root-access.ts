// Root in a guild without a seat (#5077): the members' own reads and the
// changes of the manage page. Each change goes to the staff log under root's
// own name. Everything else asks ./guards, where only a member's rank counts.
import {
	type GuildAction,
	type GuildRank,
	guildCan,
} from "@hype/contracts/guilds-limits";

import { type OwnerPageViewer, opensEveryPage } from "../../lib/owner-or-root";
import { logStaffAction } from "../admin/logs";
import type { GuildLean } from "./dto";
import { notAMember } from "./errors";
import {
	findMember,
	type GuildActor,
	requireRank,
	type Session,
} from "./guards";

/**
 * For the members' own reads: the viewer's rank, null for root without a seat
 * (#5077), else 403 NOT_A_MEMBER.
 */
export async function requireReader(
	guild: GuildLean,
	viewer: OwnerPageViewer
): Promise<GuildRank | null> {
	const member = await findMember(guild, viewer.id);
	if (!(member || opensEveryPage(viewer.role))) {
		throw notAMember();
	}
	return member?.rank ?? null;
}

/** By what right a change is made: the actor's own rank, or as root (#5077). */
export type RankAccess = "rank" | "root";

/** `requireRank`, or root. Such a change ends in `logRootChange`. */
export async function rankOrRoot(
	guild: GuildLean,
	actor: GuildActor,
	action: GuildAction,
	session: Session
): Promise<RankAccess> {
	if (!opensEveryPage(actor.role)) {
		await requireRank(guild, actor.id, action, session);
		return "rank";
	}
	const member = await findMember(guild, actor.id, session);
	return guildCan(member?.rank ?? null, action) ? "rank" : "root";
}

/** The staff log line of a change made as root; a change by rank has none. */
export async function logRootChange(
	access: RankAccess,
	actor: GuildActor,
	guild: GuildLean,
	did: string,
	session: Session
): Promise<void> {
	if (access === "root") {
		await logStaffAction(
			actor,
			`${did} guild [${guild.tag}] ${guild.name} (${String(guild._id)})`,
			{ session }
		);
	}
}

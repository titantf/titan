// The news of a party that wants players (titantf/titan#2202): one post in the
// activity feed, for a party others can join that has something to play. The
// feed makes the post from the activity (../../social/activity-bridge.ts).
import { ActivityModel } from "@hype/db";

import { logEvent } from "../../../lib/request-log";
import { publicOnly } from "../public-people";
import { isFull, type PartyRow, sizeOf } from "./rules";

const PARTY_ACTIVITY = "lfg.party";
/** A leader who changes their mind does not fill the feed. */
const POST_EVERY_MS = 6 * 3_600_000;

/**
 * Posts that the party looks for players. A leader with a private profile is
 * not named anywhere, so they get no post. What the player did is saved
 * already, so a failure here is only logged.
 */
export async function postParty(
	party: PartyRow | null,
	now: Date
): Promise<void> {
	if (!party?.target || party.joinMode === "invite" || isFull(party)) {
		return;
	}
	const { leaderId } = party;
	try {
		const [posted, named] = await Promise.all([
			ActivityModel.exists({
				actorId: leaderId,
				createdAt: { $gt: new Date(now.getTime() - POST_EVERY_MS) },
				type: PARTY_ACTIVITY,
			}),
			publicOnly([leaderId]),
		]);
		if (posted || named.length === 0) {
			return;
		}
		await ActivityModel.create({
			actorId: leaderId,
			createdAt: now,
			payload: {
				players: sizeOf(party) - party.members.length,
				target: party.target,
				title: party.title,
			},
			refId: String(party._id),
			refType: "Party",
			type: PARTY_ACTIVITY,
		});
	} catch (error) {
		logEvent("error", {
			action: "servers.party.post",
			error: error instanceof Error ? error.message : String(error),
			party: String(party._id),
		});
	}
}

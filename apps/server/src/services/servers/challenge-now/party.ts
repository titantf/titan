// "Challenge now" (#1894): the player's party. Once the server is ready every
// member gets a place on it, the same as from the server queue, and a notice.
import { playedMapName } from "@hype/contracts/map-names";
import type { mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { notify } from "../../core/notifications";
import { askReadyAgain, partyMembers } from "../party/play";
import { writePlaces } from "../party/queue-rows";
import { tellReady } from "../party/ready-notice";
import type { WorldServer } from "./world";

type ObjectId = mongoose.Types.ObjectId;

/** Website, bell and push: with the party invites' switch (push/prefs.ts). */
export const CHALLENGE_NOTICE_TYPE = "servers.challenge";

interface Going {
	matchId: string;
	partyId: ObjectId;
	reservedUntil: Date;
	serverId: ObjectId;
	steamId: string;
	title: string;
	userId: ObjectId;
}

/** Seats the rest of the party on the ready server and tells them. */
export async function bringParty(
	{ matchId, partyId, reservedUntil, serverId, steamId, title, userId }: Going,
	server: WorldServer,
	now: Date
): Promise<void> {
	const members = (await partyMembers(partyId, userId, now)).filter(
		(member) => !server.playing.has(member.steamId)
	);
	// A leader who plays there already asked for no seats: there may be too few.
	const full = server.playing.has(steamId) && server.free < members.length;
	if (members.length === 0 || full) {
		return;
	}
	await withTransaction((session) =>
		writePlaces(
			members,
			{ id: partyId, leader: steamId },
			{
				joinedAt: now,
				matchId,
				reservedUntil,
				seenAt: now,
				serverId,
				serverIds: [serverId],
				target: null,
				title,
			},
			session
		)
	);
	await askReadyAgain([partyId]);
	await tellReady(
		{ ...server, map: playedMapName(server.map) },
		members.map((member) => ({ steamId: member.steamId, title })),
		reservedUntil,
		now
	);
	await Promise.all(
		members.map((member) =>
			notify({
				category: "activity",
				href: `/servers/${server.id}`,
				message: `${title} is on at ${server.name}. Join your party there.`,
				recipientId: member.userId,
				senderId: userId,
				title: "Your party's server is ready",
				type: CHALLENGE_NOTICE_TYPE,
			})
		)
	);
}

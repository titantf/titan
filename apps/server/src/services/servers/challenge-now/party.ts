// "Challenge now" (#1894): the player's party. Once the server is ready every
// member gets a place on it, the same as from the server queue, and a notice.
// With too few seats next to a leader who plays there they wait for them in
// the server queue.
import { playedMapName } from "@hype/contracts/map-names";
import { type mongoose, ServerQueueModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { notify } from "../../core/notifications";
import { askReadyAgain, partyMembers } from "../party/play";
import { writePlaces } from "../party/queue-rows";
import { tellReady } from "../party/ready-notice";
import type { PartyPlayer } from "../party/rules";
import { mostSeats } from "../queue/world";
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

/**
 * The rest of the party waits for seats on the server its leader plays on: the
 * queue (../queue/rules.ts) sends them there and tells them.
 */
async function waitForSeats(
	members: readonly PartyPlayer[],
	{ partyId, serverId, steamId, title, userId }: Going,
	now: Date
): Promise<void> {
	await withTransaction(async (session) => {
		// The leader is there. What they waited for before is over.
		await ServerQueueModel.deleteOne({ matchId: null, userId }, { session });
		await writePlaces(
			members,
			{ id: partyId, leader: steamId },
			{
				joinedAt: now,
				seenAt: now,
				serverIds: [serverId],
				target: null,
				title,
			},
			session
		);
	});
}

/** Seats the rest of the party on the ready server and tells them. */
export async function bringParty(
	going: Going,
	server: WorldServer,
	now: Date
): Promise<void> {
	const { matchId, partyId, reservedUntil, serverId, steamId, title, userId } =
		going;
	const others = await partyMembers(partyId, userId, now);
	const members = others.filter(
		(member) => !server.playing.has(member.steamId)
	);
	if (members.length === 0) {
		return;
	}
	// A leader who plays there already asked for no seats: there may be too few.
	if (server.playing.has(steamId) && server.free < members.length) {
		// A server that never has room for all of them is not waited for.
		if (others.length < (await mostSeats([server.id]))) {
			await waitForSeats(members, going, now);
		}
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

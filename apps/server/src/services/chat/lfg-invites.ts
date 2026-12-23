// Party invites (#494): a party leader invites one player. The player gets a
// website notification (bell, corner notice, device push) and, while they are
// on a game server, a chat line there (`party.invite`, titan-players). A
// player who is on no server sees the unread reminder on their next visit.
import type { PartyInviteResponse } from "@hype/contracts/chat";
import {
	LfgPartyModel,
	type mongoose,
	NotificationModel,
	ProfileModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { PARTY_INVITE_NOTICE } from "@hype/game-contract";

import { notify } from "../core/notifications";
import { queuePlayerPush } from "../game/core/player-push";
import { assertNotBlocked } from "../social/block-checks";
import { ObjectId } from "./db";
import type { ChatActor } from "./emotes";
import { ChatError } from "./errors";
import { LFG_VISIBLE_MS } from "./format";

/** Notification type; the website puts a Join button on it. */
export const PARTY_INVITE_TYPE = "lfg.invite";

interface PlayerRow {
	name?: string;
	steamId: string;
	userId: mongoose.Types.ObjectId;
}

const playerOf = (steamId: string) =>
	ProfileModel.findOne(
		{ steamId },
		{ name: 1, steamId: 1, userId: 1 }
	).lean<PlayerRow | null>();

/** The leader's newest party that is still on the board. */
const openPartyOf = (leaderId: string, now: Date) =>
	LfgPartyModel.findOne(
		{
			createdAt: { $gt: new Date(now.getTime() - LFG_VISIBLE_MS) },
			leaderId: new ObjectId(leaderId),
		},
		{ title: 1 }
	)
		.sort({ createdAt: -1, _id: -1 })
		.lean<{ _id: ObjectId; title: string } | null>();

/**
 * Invite `steamId` to the actor's open party. One invite per player and party:
 * asking again answers "already" and sends nothing.
 */
export async function invitePlayerToParty(
	actor: ChatActor,
	steamId: string,
	now = new Date()
): Promise<PartyInviteResponse> {
	if (steamId === actor.steamId) {
		throw new ChatError(
			400,
			"CANNOT_INVITE_SELF",
			"You cannot invite yourself."
		);
	}
	const [party, target, leader] = await Promise.all([
		openPartyOf(actor.userId, now),
		playerOf(steamId),
		playerOf(actor.steamId),
	]);
	if (!party) {
		throw new ChatError(
			404,
			"NO_PARTY",
			"You have no open party. Start one first."
		);
	}
	if (!target) {
		throw new ChatError(404, "PLAYER_NOT_FOUND", "Player not found.");
	}
	await assertNotBlocked(actor.userId, target.userId);

	const partyId = String(party._id);
	const from = leader?.name || "A player";
	const status = await withTransaction(async (session) => {
		const sent = await NotificationModel.exists({
			"payload.partyId": partyId,
			recipientId: target.userId,
			senderId: new ObjectId(actor.userId),
			type: PARTY_INVITE_TYPE,
		}).session(session);
		if (sent) {
			return "already" as const;
		}
		await notify(
			{
				category: "activity",
				// The board, narrowed to this leader's party.
				href: `/servers/parties?q=${actor.steamId}`,
				message: `${from} invited you to join their party: "${party.title}"`,
				payload: { partyId },
				recipientId: target.userId,
				senderId: actor.userId,
				title: "Party invite",
				type: PARTY_INVITE_TYPE,
			},
			session
		);
		await queuePlayerPush(
			{
				hot: [],
				notice: {
					data: { from, title: party.title },
					kind: PARTY_INVITE_NOTICE,
				},
				steamId: target.steamId,
			},
			session,
			now
		);
		return "invited" as const;
	});
	return { partyId, status, title: party.title };
}

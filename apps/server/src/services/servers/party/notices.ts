// What a party tells players (titantf/titan#2202): an invite (website, push
// and, while they play on a server of ours, a chat line there), a question to
// the leader, and the leader's yes.
import {
	PARTY_ACCEPT_TYPE,
	PARTY_INVITE_TYPE,
	PARTY_REQUEST_TYPE,
} from "@hype/contracts/party";
import { type mongoose, ProfileModel } from "@hype/db";
import { PARTY_INVITE_NOTICE } from "@hype/game-contract";

import { notify } from "../../core/notifications";
import { shownName } from "../../core/user-cards";
import { queuePlayerPush } from "../../game/core/player-push";
import type { PartyPlayer, PartyRow } from "./rules";

type Session = mongoose.ClientSession;

/** Where a party is on the website. */
export const PARTY_HREF = "/servers#party";

async function nameOf(
	{ steamId }: PartyPlayer,
	session: Session
): Promise<string> {
	const profile = await ProfileModel.findOne({ steamId })
		.select("name")
		.session(session)
		.lean<{ name?: string } | null>();
	return shownName(profile?.name) || "A player";
}

const toPlay = ({ title }: PartyRow) => (title ? ` to play ${title}` : "");

export async function tellInvite(
	party: PartyRow,
	by: PartyPlayer,
	guest: PartyPlayer,
	now: Date,
	session: Session
): Promise<void> {
	const from = await nameOf(by, session);
	await notify(
		{
			category: "activity",
			href: PARTY_HREF,
			message: `${from} invited you to their party${toPlay(party)}.`,
			payload: { partyId: String(party._id) },
			recipientId: guest.userId,
			senderId: by.userId,
			title: "Party invite",
			type: PARTY_INVITE_TYPE,
		},
		session
	);
	await queuePlayerPush(
		{
			hot: [],
			notice: {
				data: { from, title: party.title || `${from}'s party` },
				kind: PARTY_INVITE_NOTICE,
			},
			steamId: guest.steamId,
		},
		session,
		now
	);
}

export async function tellRequest(
	party: PartyRow,
	guest: PartyPlayer,
	session: Session
): Promise<void> {
	await notify(
		{
			category: "activity",
			href: PARTY_HREF,
			message: `${await nameOf(guest, session)} wants to join your party.`,
			payload: { partyId: String(party._id) },
			recipientId: party.leaderId,
			senderId: guest.userId,
			title: "Somebody wants to join your party",
			type: PARTY_REQUEST_TYPE,
		},
		session
	);
}

export async function tellAccepted(
	party: PartyRow,
	leader: PartyPlayer,
	guest: PartyPlayer,
	session: Session
): Promise<void> {
	await notify(
		{
			category: "activity",
			href: PARTY_HREF,
			message: `You are in ${await nameOf(leader, session)}'s party${toPlay(party)}.`,
			payload: { partyId: String(party._id) },
			recipientId: guest.userId,
			senderId: leader.userId,
			title: "You joined the party",
			type: PARTY_ACCEPT_TYPE,
		},
		session
	);
}

// Invites to a party and questions to join it (titantf/titan#2202). Any
// member invites; the leader answers who asked.
import type { PartyState } from "@hype/contracts/party";
import { type mongoose, PartyModel, ProfileModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { HttpError } from "../../../lib/http";
import { assertNotBlocked } from "../../social/block-checks";
import { leaveChallenge } from "../challenge-now/service";
import { tellAfter } from "../interested/fill";
import { tellAccepted, tellInvite } from "./notices";
import {
	asksFor,
	invitedTo,
	isFull,
	leads,
	memberOf,
	type PartyPlayer,
	type PartyRow,
	withInvite,
	withoutRequest,
} from "./rules";
import {
	assertWelcome,
	changeOwnParty,
	createParty,
	currentParty,
	enter,
	noParty,
	partyFull,
} from "./service";
import {
	findPartyOf,
	inTransaction,
	loadPlaying,
	saveParty,
	settled,
} from "./store";
import { readPartyState } from "./view";

type ObjectId = mongoose.Types.ObjectId;

async function playerOf(steamId: string): Promise<PartyPlayer> {
	const profile = await ProfileModel.findOne({ steamId })
		.select("steamId userId")
		.lean<{ steamId: string; userId?: ObjectId } | null>();
	if (!profile?.userId) {
		throw new HttpError(404, "PLAYER_NOT_FOUND", "Player not found.");
	}
	return { steamId: profile.steamId, userId: profile.userId };
}

async function invite(
	player: PartyPlayer,
	guest: PartyPlayer,
	now: Date
): Promise<void> {
	const playing = await loadPlaying(now);
	await inTransaction(async (session) => {
		const found = await findPartyOf(player.userId, session);
		const party =
			(found && (await settled(found, playing, now, session))) ??
			// Inviting somebody starts a party.
			(await createParty(player, {}, now, session));
		if (memberOf(party, guest.userId) || invitedTo(party, guest.userId)) {
			return;
		}
		if (isFull(party)) {
			throw partyFull();
		}
		await assertWelcome(guest.userId, party);
		await saveParty(
			party,
			withInvite(party, guest, player.userId, now),
			now,
			session
		);
		await tellInvite(party, player, guest, now, session);
	});
}

/** Invites a player; asking twice sends one invite. */
export async function invitePlayer(
	player: PartyPlayer,
	steamId: string,
	now = new Date()
): Promise<PartyState> {
	if (steamId === player.steamId) {
		throw new HttpError(
			400,
			"CANNOT_INVITE_SELF",
			"You cannot invite yourself."
		);
	}
	const guest = await playerOf(steamId);
	await assertNotBlocked(player.userId, guest.userId);
	try {
		await invite(player, guest, now);
	} catch (error) {
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
		// Another page started their party at the same moment.
		await invite(player, guest, now);
	}
	return await readPartyState(player.userId, now);
}

/** "No thanks": the invite is gone. */
export async function declineInvite(
	{ userId }: PartyPlayer,
	id: string,
	now = new Date()
): Promise<PartyState> {
	await PartyModel.updateOne(
		{ _id: id, "invites.userId": userId },
		{ $pull: { invites: { userId } } }
	);
	return await readPartyState(userId, now);
}

/** Takes the question to join back. */
export async function cancelRequest(
	{ userId }: PartyPlayer,
	id: string,
	now = new Date()
): Promise<PartyState> {
	await PartyModel.updateOne(
		{ _id: id, "requests.userId": userId },
		{ $pull: { requests: { userId } } }
	);
	return await readPartyState(userId, now);
}

/** The leader lets somebody in who asked, or says no. */
export async function answerRequest(
	player: PartyPlayer,
	{ accept, steamId }: { accept: boolean; steamId: string },
	now = new Date()
): Promise<PartyState> {
	const guest = await playerOf(steamId);
	if (!accept) {
		await changeOwnParty(
			player,
			{ leader: true, what: "refuse" },
			(party) =>
				asksFor(party, guest.userId)
					? withoutRequest(party, guest.userId)
					: party,
			now
		);
		return await readPartyState(player.userId, now);
	}
	const playing = await loadPlaying(now);
	const own = await findPartyOf(player.userId);
	if (!own) {
		throw noParty();
	}
	await assertWelcome(guest.userId, own);
	const entered = await inTransaction(async (session) => {
		const party: PartyRow = await currentParty(own._id, playing, now, session);
		if (!leads(party, player.userId)) {
			throw new HttpError(
				403,
				"PARTY_LEADER_ONLY",
				"Only the party's leader can do that."
			);
		}
		if (memberOf(party, guest.userId)) {
			return null;
		}
		if (!asksFor(party, guest.userId)) {
			throw new HttpError(
				409,
				"PARTY_NOT_ASKED",
				"They do not want to join any more."
			);
		}
		if (isFull(party)) {
			throw partyFull();
		}
		const theirs = await findPartyOf(guest.userId, session);
		if (theirs && theirs.members.length > 1) {
			throw new HttpError(
				409,
				"PARTY_ELSEWHERE",
				"They are in another party now."
			);
		}
		const next = await enter(
			party,
			guest,
			{ leave: true, now, playing },
			session
		);
		await tellAccepted(next, player, guest, session);
		return next;
	});
	if (entered) {
		await leaveChallenge(guest);
		await tellAfter(entered.target, now);
	}
	return await readPartyState(player.userId, now);
}

// What the server queue, "Challenge now" and party contracts ask about a
// party (titantf/titan#2202): who goes along, and whether they can go now.
import { parseInterested } from "@hype/contracts/interested-limits";
import { type mongoose, PartyModel, ProfileModel } from "@hype/db";

import { HttpError } from "../../../lib/http";
import { shownName } from "../../core/user-cards";
import { findPlace } from "../interested/places";
import { writeLines } from "./chat-lines";
import { leads, type Member, type PartyPlayer, present } from "./rules";
import { findParty, findPartyOf, loadPlaying, settleParty } from "./store";

type ObjectId = mongoose.Types.ObjectId;

export interface PlayingParty {
	id: ObjectId;
	/** SteamID64 of the leader. */
	leader: string;
	/** Everybody who goes, the leader included. */
	members: PartyPlayer[];
}

const wordsOf = (names: readonly string[]) =>
	names.length < 2
		? (names[0] ?? "")
		: `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

async function namesOf(members: readonly Member[]): Promise<string> {
	const profiles = await ProfileModel.find({
		userId: { $in: members.map(({ userId }) => userId) },
	})
		.select("name steamId")
		.lean<{ name?: string; steamId: string }[]>();
	const names = new Map(profiles.map((p) => [p.steamId, shownName(p.name)]));
	return wordsOf(
		members.map(({ steamId }) => names.get(steamId) || "A player")
	);
}

/** Refuses while somebody who is there is not ready, and says who. */
async function assertReady(late: readonly Member[]): Promise<void> {
	if (late.length > 0) {
		throw new HttpError(
			409,
			"PARTY_NOT_READY",
			`${await namesOf(late)} ${late.length > 1 ? "are" : "is"} not ready yet.`
		);
	}
}

/**
 * The party the player takes along; null when they play alone. Only the
 * leader starts something, and everybody who is there has to be ready. Who is
 * away does not hold the others up and is left out.
 */
export async function partyToPlay(
	{ userId }: PartyPlayer,
	now: Date
): Promise<PlayingParty | null> {
	const found = await findPartyOf(userId);
	if (!found) {
		return null;
	}
	const playing = await loadPlaying(now);
	const party = await settleParty(found, playing, now);
	if (!party?.members.some((one) => String(one.userId) === String(userId))) {
		return null;
	}
	if (!leads(party, userId)) {
		throw new HttpError(
			409,
			"PARTY_LEADER_PICKS",
			"Your party's leader picks what you play. Leave the party to play something else."
		);
	}
	const { here, notReady } = present(party, playing, now);
	await assertReady(notReady);
	return {
		id: party._id,
		leader: party.leaderSteamId,
		members: here.map((one) => ({
			steamId: one.steamId,
			userId: one.userId,
		})),
	};
}

/** The leader started this: it is what the party plays now. */
export async function partyPlays(
	party: PlayingParty | null,
	key: string | null | undefined,
	now: Date
): Promise<void> {
	const target = party && key ? parseInterested(key) : null;
	const place = target && (await findPlace(target, now));
	const leader = party?.members.find((one) => one.steamId === party.leader);
	if (!(party && place && leader)) {
		return;
	}
	const { modifiedCount } = await PartyModel.updateOne(
		{ _id: party.id, target: { $ne: key } },
		{ $set: { size: place.size, target: key, title: place.title } }
	);
	if (modifiedCount > 0) {
		await writeLines(
			party.id,
			[{ ...leader, kind: "pick", text: place.title }],
			now
		);
	}
}

/** Everybody in the party who is there, but `userId`. */
export async function partyMembers(
	partyId: ObjectId,
	userId: ObjectId,
	now: Date
): Promise<PartyPlayer[]> {
	const party = await findParty(partyId);
	if (!party) {
		return [];
	}
	return present(party, await loadPlaying(now), now)
		.here.filter((one) => String(one.userId) !== String(userId))
		.map(({ steamId, userId: id }) => ({ steamId, userId: id }));
}

/** They are on their way: the next game needs a new Ready. */
export async function askReadyAgain(
	partyIds: readonly (ObjectId | string)[]
): Promise<void> {
	if (partyIds.length > 0) {
		await PartyModel.updateMany(
			{ _id: { $in: partyIds } },
			{ $set: { "members.$[].readyAt": null } }
		);
	}
}

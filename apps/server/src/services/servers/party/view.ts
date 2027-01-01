// A party as the site shows it (titantf/titan#2202): to its members, to
// somebody who is invited, and on the public list.
import { parseInterested } from "@hype/contracts/interested-limits";
import {
	type OpenParty,
	PARTY_ASK_MS,
	type Party,
	type PartyInvite,
	type PartyState,
} from "@hype/contracts/party";
import {
	ChallengeNowModel,
	type mongoose,
	PartyModel,
	ServerQueueModel,
} from "@hype/db";

import { timedPart } from "../../../lib/request-log";
import { loadUserCards, type UserCard } from "../../core/user-cards";
import { type Place, shownPlace } from "../interested/places";
import { peopleOf, publicOnly } from "../public-people";
import { chatNews } from "./chat";
import {
	asksFor,
	invitedTo,
	isAway,
	isReady,
	leads,
	memberOf,
	type PartyRow,
	type Playing,
	pruned,
	sizeOf,
} from "./rules";
import { findPartyOf, loadPlaying } from "./store";

type ObjectId = mongoose.Types.ObjectId;
type Cards = ReadonlyMap<string, UserCard>;

/** Invites shown at once: the newest. */
const INVITES_MAX = 5;
/** Parties read to find them; an invite waits ten minutes only. */
const INVITES_READ = 50;

const idsOf = (list: readonly { userId: ObjectId }[]) =>
	list.map(({ userId }) => String(userId));

/** The queue or the server the party waits for. */
async function playOf(
	party: PartyRow,
	userId: ObjectId
): Promise<Party["play"]> {
	const [queued, challenge] = await Promise.all([
		ServerQueueModel.findOne({ userId }).select("title").lean(),
		ChallengeNowModel.findOne({ userId: party.leaderId })
			.select("title")
			.lean(),
	]);
	if (queued) {
		return { kind: "queue", title: queued.title };
	}
	return challenge ? { kind: "challenge", title: challenge.title } : null;
}

/** What they play as it is now: its picture and how to start it. */
async function placeOf(
	party: Pick<PartyRow, "target">,
	now: Date
): Promise<Pick<Place, "map" | "play">> {
	const target = parseInterested(party.target ?? "");
	const place = target && (await shownPlace(target, now));
	return place ?? { map: "", play: null };
}

async function ownView(
	party: PartyRow,
	userId: ObjectId,
	playing: Playing,
	now: Date
): Promise<Party> {
	const leading = leads(party, userId);
	const requests = leading ? party.requests : [];
	const [cards, place, play, chat] = await Promise.all([
		timedPart(
			"partyCards",
			loadUserCards(idsOf([...party.members, ...party.invites, ...requests]))
		),
		timedPart("partyPlace", placeOf(party, now)),
		playOf(party, userId),
		timedPart("partyChat", chatNews(party, userId)),
	]);
	return {
		challenge: place.play,
		chat,
		code: party.code,
		id: String(party._id),
		invited: peopleOf(idsOf(party.invites), cards),
		joinMode: party.joinMode,
		leading,
		map: place.map,
		members: party.members.flatMap((member) =>
			peopleOf([String(member.userId)], cards).map((person) => ({
				...person,
				awaySince: isAway(member, playing, now)
					? member.seenAt.toISOString()
					: null,
				leader: leads(party, member.userId),
				playingOn: playing.get(member.steamId) ?? null,
				ready: isReady(party, member),
			}))
		),
		play,
		requests: peopleOf(idsOf(requests), cards),
		size: sizeOf(party),
		target: party.target ?? null,
		title: party.title,
	};
}

/** Parties as everybody sees them; `viewer` is null signed out. */
export async function openViews(
	parties: readonly PartyRow[],
	viewer: ObjectId | null,
	now: Date
): Promise<OpenParty[]> {
	const members = parties.flatMap((party) => party.members);
	const named = new Set(await publicOnly(members.map((one) => one.userId)));
	const [cards, places]: [Cards, Pick<Place, "map">[]] = await Promise.all([
		loadUserCards([...named]),
		Promise.all(parties.map((party) => placeOf(party, now))),
	]);
	return parties.map((party, n) => {
		const shown = idsOf(party.members).filter((id) => named.has(id));
		const leader = shown.filter((id) => id === String(party.leaderId));
		return {
			asked: viewer !== null && asksFor(party, viewer) !== undefined,
			count: party.members.length,
			hidden: party.members.length - shown.length,
			id: String(party._id),
			joinMode: party.joinMode,
			leader: peopleOf(leader, cards)[0] ?? null,
			map: places[n]?.map ?? "",
			people: peopleOf(shown, cards),
			size: sizeOf(party),
			target: party.target ?? null,
			title: party.title,
		};
	});
}

async function invitesOf(
	userId: ObjectId,
	playing: Playing,
	now: Date
): Promise<PartyInvite[]> {
	const found = await PartyModel.find({
		invites: {
			$elemMatch: {
				sentAt: { $gt: new Date(now.getTime() - PARTY_ASK_MS) },
				userId,
			},
		},
	})
		.limit(INVITES_READ)
		.lean<PartyRow[]>();
	const sentAt = (party: PartyRow) =>
		invitedTo(party, userId)?.sentAt.getTime() ?? 0;
	const parties = found
		.flatMap((party) => pruned(party, playing, now) ?? [])
		.sort((a, b) => sentAt(b) - sentAt(a))
		.slice(0, INVITES_MAX);
	if (parties.length === 0) {
		return [];
	}
	const [views, cards] = await Promise.all([
		openViews(parties, userId, now),
		loadUserCards(
			parties.flatMap((party) =>
				String(invitedTo(party, userId)?.byId ?? party.leaderId)
			)
		),
	]);
	return views.flatMap((view, n) => {
		const invite = parties[n] && invitedTo(parties[n], userId);
		return invite
			? {
					...view,
					from: cards.get(String(invite.byId))?.name ?? "A player",
					until: new Date(invite.sentAt.getTime() + PARTY_ASK_MS).toISOString(),
				}
			: [];
	});
}

/** Whether an invite waits for the player, over or not. */
export const isInvited = async (userId: ObjectId): Promise<boolean> =>
	(await PartyModel.exists({ "invites.userId": userId })) !== null;

/**
 * The player's party and the invites that wait for them. Reads only.
 * `loaded`: what the caller has just read of it.
 */
export async function readPartyState(
	userId: ObjectId,
	now = new Date(),
	loaded: {
		invited?: boolean;
		party?: PartyRow | null;
		playing?: Playing;
	} = {}
): Promise<PartyState> {
	const [found, invited] = await Promise.all([
		loaded.party === undefined ? findPartyOf(userId) : loaded.party,
		loaded.invited ?? isInvited(userId),
	]);
	if (!(found || invited)) {
		return { invites: [], party: null };
	}
	const playing = loaded.playing ?? (await loadPlaying(now));
	const party = found && pruned(found, playing, now);
	const [invites, own] = await Promise.all([
		invited ? invitesOf(userId, playing, now) : [],
		party && memberOf(party, userId)
			? ownView(party, userId, playing, now)
			: null,
	]);
	return { invites, party: own };
}

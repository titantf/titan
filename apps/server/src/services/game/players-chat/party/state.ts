// What `!party` shows (titantf/titan#2202): the website's party, where the
// queue stands, and the server that keeps a place for the player.
import type { ChallengeState } from "@hype/contracts/challenge-now";
import {
	type InterestedTarget,
	interestedKey,
} from "@hype/contracts/interested-limits";
import { playedMapName } from "@hype/contracts/map-names";
import type { Party, PartyInvite } from "@hype/contracts/party";
import type {
	ServerQueueMatch,
	ServerQueueState,
} from "@hype/contracts/server-queue";
import type {
	GameParty,
	GamePartyGo,
	GamePartyInvite,
	GamePartyState,
} from "@hype/game-contract";

import { placeNow } from "../../../servers/challenge-now/rules";
import { readChallenge } from "../../../servers/challenge-now/service";
import { loadWorld } from "../../../servers/challenge-now/world";
import { findPlace } from "../../../servers/interested/places";
import { addressOf } from "../../../servers/party/ready-notice";
import { readPartyState } from "../../../servers/party/view";
import { readQueue } from "../../../servers/queue/service";
import { type PartyActor, partyActor } from "./actor";

const NOTHING: GamePartyState = {
	go: null,
	here: null,
	invites: [],
	linked: false,
	party: null,
	play: { kind: "none", text: "", title: "" },
};

const goOf = (
	match: ServerQueueMatch,
	title: string,
	now: Date
): GamePartyGo | null => {
	const address = addressOf(match.connectUrl);
	return address
		? {
				address,
				map: match.map,
				name: match.server,
				seconds: Math.max(
					0,
					Math.round((Date.parse(match.reservedUntil) - now.getTime()) / 1000)
				),
				title,
			}
		: null;
};

function queueText({ match, needed, state, waitingFor }: ServerQueueState) {
	if (state === "matched") {
		return `${match?.server} keeps a place for you.`;
	}
	if (waitingFor === "server") {
		return "No server with it is up right now.";
	}
	if (waitingFor === "seat") {
		return "Every server is full. You get a free place next.";
	}
	return needed === 1
		? "One more player and it starts."
		: `${needed} more players and it starts.`;
}

function challengeText({ line, map, match, server, state }: ChallengeState) {
	if (state === "ready") {
		return `${match?.server} keeps a place for you.`;
	}
	if (state === "changing") {
		return `${server} changes to ${playedMapName(map)}.`;
	}
	return line > 1
		? `Number ${line} in line for a server.`
		: "Next in line for a server.";
}

/** Queue and Challenge now of one player: they have one of them at most. */
export async function playNow(
	actor: PartyActor,
	now: Date
): Promise<Pick<GamePartyState, "go" | "play">> {
	const [queue, challenge] = await Promise.all([
		readQueue(actor, now),
		readChallenge(actor, now),
	]);
	if (queue.state === "waiting" || queue.state === "matched") {
		return {
			go:
				queue.state === "matched" && queue.match
					? goOf(queue.match, queue.title, now)
					: null,
			play: { kind: "queue", text: queueText(queue), title: queue.title },
		};
	}
	if (["changing", "ready", "waiting"].includes(challenge.state)) {
		return {
			go:
				challenge.state === "ready" && challenge.match
					? goOf(
							{
								...challenge.match,
								map: playedMapName(challenge.match.map),
							},
							challenge.title,
							now
						)
					: null,
			play: {
				kind: "challenge",
				text: challengeText(challenge),
				title: challenge.title,
			},
		};
	}
	return { go: null, play: NOTHING.play };
}

/** What the calling server plays, as something a leader can pick. */
async function playsHere(
	serverId: string,
	now: Date
): Promise<GamePartyState["here"]> {
	const server = (await loadWorld(now)).get(serverId);
	if (!server) {
		return null;
	}
	const { map, mission } = placeNow(server);
	const wanted: InterestedTarget[] = [
		...(mission ? [{ kind: "mission", map, mission } as const] : []),
		{ kind: "map", map },
	];
	const found = await Promise.all(
		wanted.map(async (target) => {
			const place = await findPlace(target, now);
			return place
				? { target: interestedKey(target), title: place.title }
				: null;
		})
	);
	return found.find((one) => one !== null) ?? null;
}

const partyOf = (party: Party, serverId: string): GameParty => ({
	challenge: party.challenge !== null,
	id: party.id,
	joinMode: party.joinMode,
	leading: party.leading,
	members: party.members.map((member) => ({
		away: member.awaySince !== null,
		here: member.playingOn?.id === serverId,
		leader: member.leader,
		name: member.name,
		ready: member.ready,
		server: member.playingOn?.name ?? "",
		steamId: member.steamId,
	})),
	requests: party.requests.map(({ name, steamId }) => ({ name, steamId })),
	size: party.size,
	target: party.target,
	title: party.title,
	unread: party.chat.unread,
});

const inviteOf = (invite: PartyInvite): GamePartyInvite => ({
	count: invite.count,
	from: invite.from,
	id: invite.id,
	size: invite.size,
	title: invite.title,
});

export async function gamePartyState(
	actor: PartyActor,
	serverId: string,
	now = new Date()
): Promise<GamePartyState> {
	const [{ invites, party }, plays] = await Promise.all([
		readPartyState(actor.userId, now),
		playNow(actor, now),
	]);
	return {
		...plays,
		here: party?.leading ? await playsHere(serverId, now) : null,
		invites: invites.map(inviteOf),
		linked: true,
		party: party && partyOf(party, serverId),
	};
}

/** `GET /players/:steamId64/party`. */
export async function readGameParty(
	steamId: string,
	serverId: string
): Promise<GamePartyState> {
	const actor = await partyActor(steamId);
	return actor ? await gamePartyState(actor, serverId) : NOTHING;
}

/** The state of a player without a website account. */
export const NO_ACCOUNT = NOTHING;

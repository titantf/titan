/**
 * Your party on the website (titantf/titan#2202), the parts without a page:
 * who is ready, the lines the panel and the bar show, what the leader can
 * start. Pure (bun-tested).
 */
import type { ChallengeState } from "@hype/contracts/challenge-now";
import type { PickTarget } from "@hype/contracts/interested";
import { parseInterested } from "@hype/contracts/interested-limits";
import type { Party, PartyMember } from "@hype/contracts/party";
import type { PartyJoinMode } from "@hype/contracts/party-limits";
import type { ServerQueueState } from "@hype/contracts/server-queue";

import { countLabel } from "@/lib/format";

import { kindLine } from "../interested/interested-model";
import { clock } from "../queue/queue-model";
import { prettyMap } from "../rotation-model";

/** Where a notice about a party goes, and the panel's id on that page. */
export const PARTY_ID = "party";
export const PARTY_HREF = `/servers#${PARTY_ID}`;
/** The places around you on the Play page. */
const SQUAD_PLACES = 4;

/** Tiles of a party on the page, also of one with more places. */
const TILES = 6;

type Queue = Pick<
	ServerQueueState,
	"joinedAt" | "match" | "mayLeave" | "state"
>;
type Challenge = Pick<ChallengeState, "joinedAt" | "map" | "match" | "state">;

/** What the party waits for, from the queue and from "Challenge now". */
export interface Waits {
	challenge: Challenge | undefined;
	queue: Queue | undefined;
}

export interface Readiness {
	/** Everybody who is there is ready. */
	all: boolean;
	/** Members who are away: they stay behind. */
	away: number;
	/** Members who are there. */
	here: number;
	ready: number;
	/** Who the party waits for, by name. */
	waitingFor: string[];
}

/** The leader is always there: they are the one who starts. */
const isHere = (member: PartyMember) =>
	member.leader || member.awaySince === null;

export function readiness({ members }: Pick<Party, "members">): Readiness {
	const here = members.filter(isHere);
	const late = here.filter((member) => !member.ready);
	return {
		all: late.length === 0,
		away: members.length - here.length,
		here: here.length,
		ready: here.length - late.length,
		waitingFor: late.map((member) => member.name),
	};
}

export const myselfIn = (
	{ members }: Pick<Party, "members">,
	steamId: string | null | undefined
): PartyMember | null =>
	members.find((member) => member.steamId === steamId) ?? null;

export const leaderOf = ({ members }: Pick<Party, "members">): string =>
	members.find((member) => member.leader)?.name ?? "the leader";

/**
 * Who leads once the leader is gone: who is in the party the longest, of those
 * who are there.
 */
export function nextLeader({ members }: Pick<Party, "members">): string {
	const others = members.filter((member) => !member.leader);
	const next = others.find((member) => member.awaySince === null) ?? others[0];
	return next?.name ?? "";
}

export const placesLeft = ({
	members,
	size,
}: Pick<Party, "members" | "size">): number =>
	Math.max(0, size - members.length);

/**
 * The open places that are drawn, by their number: up to six tiles with the
 * members, and always one while there is room.
 */
export function openTiles(party: Pick<Party, "members" | "size">): number[] {
	const drawn = Math.max(1, TILES - party.members.length);
	return Array.from(
		{ length: Math.min(placesLeft(party), drawn) },
		(_, index) => index
	);
}

/** The picker's list: of one kind, with every word in the name or the map. */
export function searchTargets(
	items: readonly PickTarget[],
	{ kind, text }: { kind: PickTarget["kind"] | null; text: string }
): PickTarget[] {
	const words = text.toLowerCase().split(" ").filter(Boolean);
	return items.filter((item) => {
		const hay =
			`${item.title} ${item.note} ${prettyMap(item.map)} ${item.map}`.toLowerCase();
		return (
			(kind === null || item.kind === kind) &&
			words.every((word) => hay.includes(word))
		);
	});
}

export type MemberLook = "away" | "ready" | "waiting";

/** The line under a member's name. */
export function memberLine(
	{ awaySince, leader, ready }: PartyMember,
	now: number
): { look: MemberLook; text: string } {
	if (awaySince !== null) {
		const minutes = Math.floor((now - Date.parse(awaySince)) / 60_000);
		return { look: "away", text: `Away ${Math.max(1, minutes)} min` };
	}
	if (leader) {
		return { look: "ready", text: "Leader, ready" };
	}
	return ready
		? { look: "ready", text: "Ready" }
		: { look: "waiting", text: "Not ready" };
}

/** The word under a member's name on the stage, without a clock. */
export function stageLine({ awaySince, leader, ready }: PartyMember): string {
	if (awaySince !== null) {
		return "Away";
	}
	if (leader) {
		return "Leader";
	}
	return ready ? "Ready" : "Not ready";
}

/** "Mission on Decoy" or "Playlist": what kind of thing the party plays. */
export function targetLine({
	map,
	target,
	title,
}: Pick<Party, "map" | "target"> & { title?: string }): string {
	const kind = parseInterested(target ?? "")?.kind;
	return kind ? kindLine({ kind, map, note: "", title }) : "Nothing picked yet";
}

/** What the party plays, as its heading. */
export const partyTitle = ({ title }: Pick<Party, "title">): string =>
	title || "Your party";

const waitedOf = (joinedAt: string | null | undefined, now: number) =>
	clock(now - Date.parse(joinedAt ?? new Date(now).toISOString()));

/** Where the way to a server stands; null: nothing was started. */
export function playLine(
	play: Party["play"],
	{ challenge, queue }: Waits,
	now: number
): { ready: boolean; text: string } | null {
	if (queue?.state === "matched" || challenge?.state === "ready") {
		return { ready: true, text: "Your server is ready" };
	}
	if (queue?.state === "waiting") {
		return {
			ready: false,
			text: `In the queue, ${waitedOf(queue.joinedAt, now)}`,
		};
	}
	if (challenge?.state === "changing") {
		return {
			ready: false,
			text: `Loading ${prettyMap(challenge.map)}, ${waitedOf(challenge.joinedAt, now)}`,
		};
	}
	if (challenge?.state === "waiting") {
		return {
			ready: false,
			text: `In line for a server, ${waitedOf(challenge.joinedAt, now)}`,
		};
	}
	if (play) {
		return {
			ready: false,
			text: play.kind === "queue" ? "In the queue" : "Getting a server",
		};
	}
	return null;
}

/**
 * Who may end the wait: the leader for everybody, and a member who waits for a
 * server while the leader does not.
 */
export const mayStop = (
	{ leading }: Pick<Party, "leading">,
	{ queue }: Waits
): boolean =>
	leading || (queue?.state === "waiting" && queue.mayLeave === true);

export const readyCount = ({ here, ready }: Readiness): string =>
	`${ready} of ${here} ready`;

/** The one line of the bar: the first of these that is true. */
export function barLine(
	party: Party,
	waits: Waits,
	{ now, steamId }: { now: number; steamId: string | null }
): string {
	const playing = playLine(party.play, waits, now);
	if (playing) {
		return playing.text;
	}
	const [asks] = party.requests;
	if (asks) {
		return `${asks.name} asks to join`;
	}
	if (myselfIn(party, steamId)?.ready === false) {
		return "You are not ready";
	}
	return party.members.length === 1
		? "Only you so far"
		: readyCount(readiness(party));
}

const names = (list: readonly string[]) =>
	list.length > 2
		? `${list.slice(0, 2).join(", ")} and ${list.length - 2} more`
		: list.join(" and ");

/** The two lines beside the buttons while nothing was started. */
export function footLines(party: Party): { line: string; title: string } {
	const state = readiness(party);
	const stays =
		state.away > 0
			? `${countLabel(state.away, "player")} away ${state.away === 1 ? "stays" : "stay"} behind`
			: "";
	if (party.members.length === 1) {
		return {
			line: party.target
				? "Start alone, or invite players first"
				: "Pick what to play and invite players",
			title: "Only you so far",
		};
	}
	if (!party.leading) {
		return {
			line: party.target
				? `${leaderOf(party)} starts when everyone is ready`
				: `${leaderOf(party)} picks what you play`,
			title: state.all ? "Everyone is ready" : readyCount(state),
		};
	}
	if (!state.all) {
		return {
			line: `Waiting for ${names(state.waitingFor)}`,
			title: readyCount(state),
		};
	}
	return {
		line: stays || (party.target ? "Start when you like" : "Pick what to play"),
		title: "Everyone is ready",
	};
}

/**
 * What the leader starts with: a mission, a record, a map or a contract gets a
 * server of its own when one can be made ready for it.
 */
export function startWith({
	challenge,
	target,
}: Pick<Party, "challenge" | "target">): "challenge" | "pick" | "queue" {
	const kind = parseInterested(target ?? "")?.kind;
	if (!kind) {
		return "pick";
	}
	return challenge && kind !== "mode" && kind !== "server"
		? "challenge"
		: "queue";
}

export const JOIN_MODES: Record<
	PartyJoinMode,
	{ hint: string; label: string; memberHint: (leader: string) => string }
> = {
	ask: {
		hint: "Players ask, you let them in.",
		label: "Ask to join",
		memberHint: (leader) => `Players ask, ${leader} lets them in.`,
	},
	invite: {
		hint: "Only players with the code or link.",
		label: "Invite only",
		memberHint: () => "Only players with the code or link.",
	},
	open: {
		hint: "Anyone can join until the party is full.",
		label: "Open",
		memberHint: () => "Anyone can join until the party is full.",
	},
};

/** A member who is on no server of ours, drawn as a player with a face alone. */
const awayFrom = ({ avatar, name, steamId }: PartyMember) => ({
	avatar,
	className: "",
	country: null,
	level: 0,
	name,
	plus: false,
	profileId: null,
	sessionMinutes: 0,
	steamId,
	team: "spectator" as const,
});

/**
 * Your party in the four places around you on the Play page: the player on a
 * server as they stand there, everybody else with their face alone. Null: a
 * place that is still open.
 */
export function squadOf<Player>(
	{ members }: Pick<Party, "members">,
	steamId: string | null,
	inGame: (steamId: string) => Player | null
): (Player | ReturnType<typeof awayFrom> | null)[] {
	const others = members.filter((member) => member.steamId !== steamId);
	return Array.from({ length: SQUAD_PLACES }, (_, index) => {
		const member = others[index];
		return member ? (inGame(member.steamId) ?? awayFrom(member)) : null;
	});
}

/** What to tell the player when a check brings something they did not do. */
export function partyNews(before: Party, now: Party | null): string | null {
	if (!now) {
		return before.members.length > 1
			? "You are not in the party any more."
			: null;
	}
	return now.id === before.id && now.leading && !before.leading
		? "You lead the party now."
		: null;
}

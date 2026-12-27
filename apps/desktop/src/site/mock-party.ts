// Browser-only stand-in for parties, "Who wants to play" and the server queue
// (#2202), held in memory. The signed-in viewer has no party and the list is
// empty; two others want to play on every quiet server. Scenarios:
// `party` (the viewer leads one of three, with a chat), `wants` (sample rows
// on the list), `server-ready` (the party's queue found a server),
// `interested-fails` (a press isn't saved).
import type {
	ChallengeState,
	ChallengeTargets,
} from "@hype/contracts/challenge-now";
import type { ChatAuthor } from "@hype/contracts/chat";
import type {
	InterestedJoin,
	InterestedState,
	PickTarget,
	PickTargets,
} from "@hype/contracts/interested";
import type { OpenParty, Party, PartyMember } from "@hype/contracts/party";
import type { PartyChatLine } from "@hype/contracts/party-chat";
import type { ServerQueueState } from "@hype/contracts/server-queue";

import type { SiteAnswer, SiteCall } from "./answer";
import {
	author,
	json,
	MEDIC,
	mocked,
	PUSHER,
	signedIn,
	VIEWER,
} from "./mock-base";

type Player = ReturnType<typeof author>;

const DEMO = author(4, "Demo Dan", 31);
const SCOUT = author(5, "Scout Sam", 9);
const PLAYERS = [VIEWER, MEDIC, PUSHER, DEMO, SCOUT];

/** Reserved for examples (RFC 5737): no server is there. */
const CONNECT_URL = "steam://connect/203.0.113.7:27015";
const MISSION = "mission:mvm_coaltown/mvm_coaltown_advanced2";
const OPEN_PARTY = "map:mvm_rottenburg";
const NEEDED = 5;
const MVM_NEEDED = 6;

const later = (minutes: number) =>
	new Date(Date.now() + minutes * 60_000).toISOString();
const hexId = (n: number) => n.toString(16).padStart(24, "0");
const same = (a: { steamId: string }) => (b: { steamId: string }) =>
	a.steamId === b.steamId;

interface Sample extends PickTarget {
	/** Who else wants it with `wants`; `hidden` are only counted. */
	hidden: number;
	others: Player[];
}

const SAMPLES: Sample[] = [
	{
		hidden: 0,
		key: MISSION,
		kind: "mission",
		map: "mvm_coaltown",
		note: "",
		others: [MEDIC, PUSHER],
		title: "Cave-in",
	},
	{
		hidden: 1,
		key: "map:pl_upward",
		kind: "map",
		map: "pl_upward",
		note: "",
		others: [MEDIC, PUSHER, DEMO, SCOUT],
		title: "Upward",
	},
	{
		hidden: 0,
		key: OPEN_PARTY,
		kind: "map",
		map: "mvm_rottenburg",
		note: "",
		others: [DEMO, SCOUT],
		title: "Rottenburg",
	},
	{
		hidden: 0,
		key: "map:koth_harvest_final",
		kind: "map",
		map: "koth_harvest_final",
		note: "",
		others: [SCOUT],
		title: "Harvest",
	},
];

const sampleOf = (target: string | null) =>
	SAMPLES.find(({ key }) => key === target);
const neededFor = (map: string) =>
	map.startsWith("mvm_") ? MVM_NEEDED : NEEDED;

const person = ({ avatar, name, steamId }: Player) => ({
	avatar,
	flair: null,
	name,
	steamId,
});

const member = (player: Player, ready: boolean): PartyMember => ({
	...person(player),
	awaySince: null,
	leader: false,
	playingOn: null,
	ready,
});

const pressed = new Set<string>();
const lines: PartyChatLine[] = [];
let party: Party | null = null;
let queue: ServerQueueState = idleQueue();
let made = 0;

function idleQueue(): ServerQueueState {
	return {
		joinedAt: null,
		match: null,
		needed: NEEDED,
		party: 0,
		state: "idle",
		title: "",
		waitingFor: "players",
	};
}

const chatAuthor = (player: Player): ChatAuthor => ({
	avatar: player.avatar,
	badge: null,
	level: player.level,
	levelBucket: 0,
	name: player.name,
	nameColor: "",
	steamId: player.steamId,
	userId: player.id,
});

function say(
	who: Player,
	text: string,
	minutes: number,
	kind: PartyChatLine["kind"] = "text"
): void {
	made += 1;
	const line: PartyChatLine = {
		at: later(-minutes),
		author: chatAuthor(who),
		id: hexId(made),
		kind,
		mine: who === VIEWER,
		text,
	};
	lines.push(line);
	if (party) {
		party.chat = {
			last: line.id,
			unread: line.mine ? 0 : party.chat.unread + 1,
		};
	}
}

function startParty(target: string | null, leader = VIEWER): Party {
	const picked = sampleOf(target);
	const map = picked?.map ?? "";
	lines.length = 0;
	return {
		challenge: null,
		chat: { last: null, unread: 0 },
		code: "SAMPLE22",
		id: hexId(0xaa),
		invited: [],
		joinMode: "open",
		leading: leader === VIEWER,
		map,
		members: [{ ...member(leader, true), leader: true }],
		play: null,
		requests: [],
		size: MVM_NEEDED,
		target,
		title: picked?.title ?? "",
	};
}

let begun = false;

/** The scenarios of `?mock=`, once: a press changes them after that. */
function begin(): void {
	if (begun) {
		return;
	}
	begun = true;
	if (!(mocked("party") || mocked("server-ready"))) {
		return;
	}
	party = startParty(MISSION);
	party.members.push(member(MEDIC, true), member(PUSHER, false));
	say(VIEWER, "Cave-in", 14, "pick");
	say(MEDIC, "", 12, "join");
	say(PUSHER, "", 9, "join");
	party.chat.unread = 0;
	say(MEDIC, "I can play medic", 6);
	say(PUSHER, "one minute, getting water", 2);
	if (mocked("server-ready")) {
		party.play = { kind: "queue", title: party.title };
		queue = {
			...idleQueue(),
			joinedAt: later(-3),
			match: {
				connectUrl: CONNECT_URL,
				id: hexId(0xbb),
				map: "Coal Town",
				reservedUntil: later(2),
				server: "Titan Sample #7",
			},
			party: party.members.length,
			state: "matched",
			title: party.title,
		};
	}
}

/** Demo Dan's party on the list, until the viewer is in one. */
const openParty = (target: string): OpenParty | null =>
	target === OPEN_PARTY && mocked("wants") && !party
		? {
				asked: false,
				count: 2,
				hidden: 0,
				id: hexId(0xcc),
				joinMode: "open",
				leader: person(DEMO),
				map: "mvm_rottenburg",
				people: [person(DEMO), person(SCOUT)],
				size: MVM_NEEDED,
				target,
				title: "Rottenburg",
			}
		: null;

function stateOf(target: string): InterestedState {
	const server = target.startsWith("server:");
	const sample = sampleOf(target);
	const others = server
		? [MEDIC, DEMO]
		: (mocked("wants") && sample?.others) || [];
	const inParty = party?.target === target;
	const mine = signedIn() && (pressed.has(target) || inParty);
	const people = [
		...(mine ? [VIEWER] : []),
		...others,
		...(inParty
			? PLAYERS.filter(
					(player) =>
						player !== VIEWER &&
						!others.some(same(player)) &&
						party?.members.some(same(player))
				)
			: []),
	].map(person);
	const hidden = mocked("wants") ? (sample?.hidden ?? 0) : 0;
	const map = sample?.map ?? "";
	return {
		available: server || sample !== undefined,
		count: people.length + hidden,
		hidden,
		href: "",
		kind: server ? "server" : (sample?.kind ?? "map"),
		map,
		mine,
		needed: neededFor(map),
		note: sample?.note ?? "",
		on: (inParty && "party") || (mine ? "pick" : null),
		party: openParty(target),
		people,
		target,
		title: sample?.title ?? "Titan SEA #5",
		until: mine ? later(60) : null,
	};
}

/** What the viewer takes part in first, then what needs the fewest. */
const list = () =>
	SAMPLES.map(({ key }) => stateOf(key))
		.filter(({ count }) => count > 0)
		.sort(
			(a, b) =>
				Number(b.mine) - Number(a.mine) ||
				a.needed - a.count - (b.needed - b.count)
		);

const partyAnswer = () => json(200, { invites: [], party });
const chatAnswer = () =>
	json(200, { emotes: {}, items: lines, partyId: party?.id ?? "" });

function read(route: string, query: URLSearchParams): SiteAnswer | null {
	switch (route) {
		case "party":
			return partyAnswer();
		case "party/chat":
			return chatAnswer();
		case "queue":
			return json(200, queue);
		case "challenge":
			return json(200, {
				joinedAt: null,
				line: 0,
				map: "",
				match: null,
				server: "",
				state: "idle",
				target: null,
				title: "",
			} satisfies ChallengeState);
		case "challenge/targets":
			return json(200, {
				missions: {},
				on: false,
				places: [],
				servers: [],
			} satisfies ChallengeTargets);
		case "interested":
			return json(200, stateOf(query.get("target") ?? ""));
		case "interested/list":
			return json(200, { items: list() });
		case "interested/targets":
			return json(200, {
				items: SAMPLES.map(({ key, kind, map, note, title }) => ({
					key,
					kind,
					map,
					note,
					title,
				})),
				tips: [],
			} satisfies PickTargets);
		case "interested/join":
			return json(200, {
				connectUrl: CONNECT_URL,
				play: null,
				server: "Titan Sample #7",
				state: "ready",
				title: "",
			} satisfies InterestedJoin);
		default:
			return null;
	}
}

/** What a press sends; each reads only its own. */
interface Body {
	joinMode?: Party["joinMode"];
	ready?: boolean;
	steamId?: string;
	target?: string | null;
	text?: string;
	title?: string;
}

function pressWant(target: string, on: boolean): SiteAnswer {
	if (mocked("interested-fails")) {
		return json(500, { error: "That did not work. Try again." });
	}
	if (on) {
		pressed.add(target);
	} else {
		pressed.delete(target);
	}
	return json(200, stateOf(target));
}

/** The presses inside a party. */
function changeParty(route: string, body: Body, mine: Party): boolean {
	switch (route) {
		case "party/check":
			return true;
		case "party/chat/read":
			mine.chat.unread = 0;
			return true;
		case "party/ready":
			mine.members = mine.members.map((one) =>
				one.steamId === VIEWER.steamId
					? { ...one, ready: body.ready ?? true }
					: one
			);
			return true;
		case "party/settings": {
			mine.joinMode = body.joinMode ?? mine.joinMode;
			if (body.target !== undefined) {
				const picked = sampleOf(body.target);
				mine.target = body.target;
				mine.map = picked?.map ?? "";
				mine.title = picked?.title ?? "";
				say(VIEWER, mine.title, 0, "pick");
			}
			return true;
		}
		case "party/invites": {
			const player = PLAYERS.find(({ steamId }) => steamId === body.steamId);
			if (player) {
				mine.invited.push(person(player));
			}
			return true;
		}
		case "party/leave":
			party = null;
			queue = idleQueue();
			return true;
		default:
			return false;
	}
}

function write(route: string, body: Body): SiteAnswer | null {
	const target = body.target ?? "";
	switch (route) {
		case "interested":
			return pressWant(target, true);
		case "interested/leave":
			return pressWant(target, false);
		case "party":
			party ??= startParty(body.target ?? null);
			return partyAnswer();
		case "party/join":
			party = startParty(OPEN_PARTY, DEMO);
			party.members.push(member(SCOUT, true), member(VIEWER, false));
			say(VIEWER, "", 0, "join");
			return partyAnswer();
		case "party/chat":
			say(VIEWER, body.text ?? "", 0);
			return chatAnswer();
		case "queue":
			queue = {
				...idleQueue(),
				joinedAt: later(0),
				party: party?.members.length ?? 1,
				state: "waiting",
				title: body.title ?? sampleOf(target)?.title ?? "",
			};
			if (party) {
				party.play = { kind: "queue", title: queue.title };
			}
			return json(200, queue);
		case "queue/check":
			return json(200, queue);
		case "queue/leave":
			queue = idleQueue();
			if (party) {
				party.play = null;
			}
			return json(200, { ok: true });
		default:
			return party && changeParty(route, body, party) ? partyAnswer() : null;
	}
}

const ROUTE =
	/^\/api\/servers\/((?:party|interested|queue|challenge)(?:\/.*)?)$/u;

/** Null for every other request. */
export function mockParty(request: SiteCall, url: URL): SiteAnswer | null {
	const route = url.pathname.match(ROUTE)?.[1];
	if (!route) {
		return null;
	}
	begin();
	if (request.method === "GET") {
		return read(route, url.searchParams);
	}
	return signedIn()
		? write(route, JSON.parse(request.body ?? "{}") as Body)
		: json(401, { error: "Sign in first." });
}

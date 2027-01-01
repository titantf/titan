// Browser-only stand-in for private messages, the guild chat and groups
// (#2034), held in memory. `?mock=messages` has made-up chats; without it the
// signed-in viewer has none; `emotes-error`: no emotes load. The window event
// `mock:chats` does what others do: `{ from, text }` writes a message,
// `{ kick }` takes the viewer out of a chat, `{ block }` blocks them.
import type {
	GroupChatCard,
	GroupChatMembers,
	GroupChatRank,
	GroupMessage,
} from "@hype/contracts/group-chats";
import type {
	PrivateMessage,
	PrivateMessageStop,
} from "@hype/contracts/private-messages";

import { mockEmoteItems } from "../lib/mock-emotes";
import type { SiteAnswer, SiteCall } from "./answer";
import {
	ago,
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
const PLAYERS = [MEDIC, PUSHER, DEMO, SCOUT];

interface Talk {
	items: PrivateMessage[];
	player: Player;
	stop: PrivateMessageStop | null;
	unread: number;
}

interface Group {
	card: GroupChatCard;
	items: GroupMessage<Player>[];
	members: Player[];
	rank: GroupChatRank;
	silenced: Set<string>;
	unread: number;
}

export interface MockChatEvent {
	/** SteamID64 of the player who blocks the viewer. */
	block?: string;
	/** SteamID64, or the chat's ref, a message comes from. */
	from?: string;
	/** Ref of the chat the viewer is taken out of. */
	kick?: string;
	text?: string;
}

const GROUP_ID = "65f0a1b2c3d4e5f6a7b8c9d0";
const INVITE_ID = "65f0a1b2c3d4e5f6a7b8c9d1";

let nextId = 0;
const newId = () => {
	nextId += 1;
	return nextId.toString(16).padStart(24, "0");
};

/** Messages oldest first; the lists hold the newest first, as the server. */
const talk = (
	player: Player,
	lines: [mine: boolean, text: string, minutes: number][],
	unread = 0,
	stop: Talk["stop"] = null
): Talk => ({
	items: lines
		.map(([mine, text, minutes], index) => ({
			at: ago(minutes),
			id: newId(),
			mine,
			...(mine ? { readAt: ago(minutes) } : {}),
			seq: index + 1,
			text,
		}))
		.reverse(),
	player,
	stop,
	unread,
});

const said = (
	sender: Player,
	text: string,
	seq: number,
	at: string,
	canRemove = false
): GroupMessage<Player> => ({
	at,
	canRemove,
	id: newId(),
	mine: sender.id === VIEWER.id,
	...(sender.id === VIEWER.id ? { readByAll: true } : {}),
	removed: false,
	sender,
	seq,
	text,
});

const card = (
	ref: string,
	name: string,
	guild: GroupChatCard["guild"] = null
): GroupChatCard => ({
	guild,
	id: guild ? "65f0a1b2c3d4e5f6a7b8c9df" : ref,
	kind: guild ? "guild" : "group",
	memberCount: 0,
	muted: false,
	name,
	picture: null,
	ref,
});

const talks: Talk[] = [
	talk(
		MEDIC,
		[
			[true, "Up for Mannworks tonight?", 64],
			[false, "Sure, I bring the Kritzkrieg.", 61],
			[false, "Ready at eight.", 7],
		],
		2
	),
	talk(PUSHER, [[false, "Good game!", 1500]], 0, "blocked"),
];

const groups: Group[] = [
	{
		card: card("guild", "Copper Crows", {
			color: "#f97316",
			emblem: "wrench",
			tag: "CROW",
		}),
		items: [
			said(DEMO, "Boss at the gate, who has stickies?", 2, ago(18), true),
			said(VIEWER, "Tour starts in ten minutes.", 1, ago(40)),
		],
		members: [VIEWER, DEMO, SCOUT],
		rank: "officer",
		silenced: new Set(),
		unread: 1,
	},
	{
		card: card(GROUP_ID, "Upward crew"),
		items: [
			said(VIEWER, "Same team as last week?", 2, ago(200)),
			said(SCOUT, "I am in.", 1, ago(230)),
		],
		members: [VIEWER, SCOUT, MEDIC],
		rank: "owner",
		silenced: new Set(),
		unread: 0,
	},
];

let invites = [
	{
		at: ago(25),
		by: PUSHER,
		id: INVITE_ID,
		memberCount: 4,
		name: "Payload night",
		picture: null,
	},
];

const on = () => mocked("messages");
const NONE = () =>
	json(404, {
		error: { code: "CHAT_NOT_FOUND", message: "You are not in this chat." },
	});
const DONE = () => json(200, { ok: true });
const cardOf = (group: Group): GroupChatCard => ({
	...group.card,
	memberCount: group.members.length,
});

function drop<Item>(list: Item[], test: (item: Item) => boolean) {
	const index = list.findIndex(test);
	if (index >= 0) {
		list.splice(index, 1);
	}
}

/** Chats with something unread, as the sidebar counts them. */
export const unreadChats = () =>
	on() ? [...talks, ...groups].filter((chat) => chat.unread > 0).length : 0;

function heard({ block, from, kick, text }: MockChatEvent) {
	if (kick) {
		drop(groups, ({ card: { ref } }) => ref === kick);
	}
	const blocker = talks.find(({ player }) => player.steamId === block);
	if (blocker) {
		blocker.stop = "blocked";
	}
	const one = talks.find(({ player }) => player.steamId === from);
	if (one && text) {
		const seq = one.items.length + 1;
		one.items.unshift({ at: ago(0), id: newId(), mine: false, seq, text });
		one.unread += 1;
	}
	const many = groups.find(({ card: { ref } }) => ref === from);
	const sender = many?.members.find(({ id }) => id !== VIEWER.id);
	if (many && sender && text) {
		many.items.unshift(said(sender, text, many.items.length + 1, ago(0)));
		many.unread += 1;
	}
}
window.addEventListener("mock:chats", (event) =>
	heard((event as CustomEvent<MockChatEvent>).detail)
);

function talkAnswer(call: SiteCall, steamId: string, rest: string) {
	const player = PLAYERS.find((one) => one.steamId === steamId);
	if (!player) {
		return json(404, { error: "This player does not exist." });
	}
	const known = talks.find((one) => one.player === player);
	const chat = known ?? talk(player, []);
	if (rest === "/read") {
		chat.unread = 0;
		return json(200, { unread: 0 });
	}
	if (call.method === "GET") {
		const { items, stop, unread } = chat;
		return json(200, {
			emotes: {},
			items: [...items],
			nextBefore: null,
			player,
			replyStop: null,
			stop,
			unread,
		});
	}
	if (chat.stop) {
		return json(403, { error: "You cannot write to this player." });
	}
	const { text } = JSON.parse(call.body ?? "{}") as { text: string };
	const message: PrivateMessage = {
		at: ago(0),
		id: newId(),
		mine: true,
		seq: chat.items.length + 1,
		text,
	};
	chat.items.unshift(message);
	if (!known) {
		talks.unshift(chat);
	}
	return json(200, { ...message, emotes: {} });
}

const membersOf = ({
	card: { kind },
	members,
	rank,
	silenced,
}: Group): GroupChatMembers<Player> => ({
	invited: [],
	items: members.map((player) => {
		const self = player.id === VIEWER.id;
		return {
			canRemove: kind === "group" && rank === "owner" && !self,
			canSilence: kind === "guild" && rank !== "member" && !self,
			joinedAt: ago(9000),
			player,
			rank: self ? rank : "member",
			silenced: silenced.has(player.steamId),
		};
	}),
});

function readGroup(group: Group, part: string): SiteAnswer {
	if (part === "members") {
		return json(200, membersOf(group));
	}
	if (part === "typing") {
		return json(200, { items: [] });
	}
	if (part.endsWith("/reads")) {
		const readers = group.members.filter(({ id }) => id !== VIEWER.id);
		return json(200, {
			items: readers.map((player) => ({ at: ago(5), player })),
		});
	}
	return json(200, {
		chat: cardOf(group),
		emotes: {},
		items: [...group.items],
		nextBefore: null,
		rank: group.rank,
		silenced: false,
		unread: group.unread,
	});
}

function addTo(group: Group, ids: string[]) {
	const players = PLAYERS.filter(({ steamId }) => ids.includes(steamId));
	group.members.push(...players);
	const added = players.map(({ steamId }) => steamId);
	return json(200, { added, id: group.card.id, invited: [], skipped: [] });
}

function writeMessage(call: SiteCall, group: Group, id: string): SiteAnswer {
	if (call.method === "DELETE") {
		const old = group.items.find((one) => one.id === id);
		if (old) {
			Object.assign(old, { canRemove: false, removed: true, text: "" });
		}
		return DONE();
	}
	const { text } = JSON.parse(call.body ?? "{}") as { text: string };
	const message = said(VIEWER, text, group.items.length + 1, ago(0));
	message.readByAll = false;
	group.items.unshift(message);
	return json(200, { ...message, emotes: {} });
}

function writeGroup(call: SiteCall, group: Group, part: string): SiteAnswer {
	const body = JSON.parse(call.body ?? "{}") as {
		muted?: boolean;
		name?: string;
		players?: string[];
		silenced?: boolean;
	};
	const [what = "", id = "", action] = part.split("/");
	if (what === "read") {
		group.unread = 0;
		return json(200, { unread: 0 });
	}
	if (what === "leave") {
		drop(groups, (one) => one === group);
	} else if (what === "muted") {
		group.card.muted = body.muted ?? false;
	} else if (what === "messages") {
		return writeMessage(call, group, id);
	} else if (what === "members" && action === "silenced") {
		group.silenced[body.silenced ? "add" : "delete"](id);
	} else if (what === "members" && call.method === "DELETE") {
		drop(group.members, ({ steamId }) => steamId === id);
	} else if (what === "members") {
		return addTo(group, body.players ?? []);
	} else if (what === "" && body.name) {
		group.card.name = body.name;
	}
	return DONE();
}

function answerInvite(id: string, answer: string): SiteAnswer {
	const invite = invites.find((one) => one.id === id);
	if (!invite) {
		return NONE();
	}
	invites = invites.filter((one) => one !== invite);
	if (answer === "accept") {
		groups.push({
			card: card(id, invite.name),
			items: [said(invite.by, "Welcome!", 1, ago(26))],
			members: [VIEWER, invite.by, SCOUT],
			rank: "member",
			silenced: new Set(),
			unread: 1,
		});
	}
	return DONE();
}

function startGroup(call: SiteCall): SiteAnswer {
	const { name, players } = JSON.parse(call.body ?? "{}") as {
		name: string;
		players: string[];
	};
	const group: Group = {
		card: card(newId(), name),
		items: [],
		members: [VIEWER],
		rank: "owner",
		silenced: new Set(),
		unread: 0,
	};
	groups.push(group);
	return addTo(group, players);
}

function listAnswer(path: string): SiteAnswer | null {
	if (path === "/api/social/messages") {
		const rows = on() ? talks.filter(({ items }) => items.length > 0) : [];
		const listed = rows.map(({ items: [last], player, unread }) => ({
			last,
			player,
			unread,
		}));
		return json(200, { emotes: {}, items: listed, nextCursor: null });
	}
	if (path === "/api/social/group-chats") {
		const rows = (on() ? groups : []).map((group) => ({
			...cardOf(group),
			last: group.items[0] ?? null,
			unread: group.unread,
		}));
		return json(200, {
			emotes: {},
			groups: rows.filter(({ kind }) => kind === "group"),
			guild: rows.find(({ kind }) => kind === "guild") ?? null,
			invites: on() ? invites : [],
		});
	}
	if (path === "/api/chat/emotes") {
		return mocked("emotes-error")
			? json(500, { error: "Internal error" })
			: json(200, { items: mockEmoteItems(), quota: null, waiting: [] });
	}
	return null;
}

/** What the lists of players to pick from ask for. */
function pickerAnswer(url: URL): SiteAnswer | null {
	if (url.pathname === "/api/core/search/users") {
		const word = (url.searchParams.get("q") ?? "").toLowerCase();
		const found = PLAYERS.filter(({ name }) =>
			name.toLowerCase().includes(word)
		);
		return json(200, { items: found });
	}
	if (url.pathname === "/api/commerce/recipients") {
		const items = [SCOUT, DEMO].map((player) => ({
			...player,
			id: player.steamId,
			reason: "Friends",
		}));
		return json(200, { items });
	}
	if (url.pathname.startsWith("/api/social/friends/")) {
		const items = [MEDIC, DEMO, SCOUT].map((player) => ({ player }));
		return json(200, { items, nextCursor: null });
	}
	if (url.pathname === "/api/media/uploads/status") {
		const limits = {
			animatedBytes: 5_242_880,
			perDay: 100,
			perHour: 30,
			stillBytes: 8_388_608,
		};
		return json(200, { enabled: true, limits });
	}
	return null;
}

const TALK = /^\/api\/social\/messages\/(\d{17})(\/read)?$/u;
const GROUP = /^\/api\/social\/group-chats\/(guild|[a-f0-9]{24})(?:\/(.+))?$/u;

/** The answer of a private chat; null for every other address. */
export function mockChats(call: SiteCall, url: URL): SiteAnswer | null {
	const path = url.pathname;
	const talkWith = path.match(TALK);
	const inGroup = path.match(GROUP);
	const reads = call.method === "GET";
	const answer = reads ? (listAnswer(path) ?? pickerAnswer(url)) : null;
	const starts = path === "/api/social/group-chats" && call.method === "POST";
	if (!(answer || talkWith || inGroup || starts)) {
		return null;
	}
	if (!signedIn()) {
		return json(401, { error: "Sign in first." });
	}
	if (answer) {
		return answer;
	}
	if (starts) {
		return startGroup(call);
	}
	if (talkWith?.[1]) {
		return talkAnswer(call, talkWith[1], talkWith[2] ?? "");
	}
	const ref = inGroup?.[1] ?? "";
	const part = inGroup?.[2] ?? "";
	if (part.startsWith("invite/")) {
		return answerInvite(ref, part.slice("invite/".length));
	}
	const group = on() && groups.find(({ card: one }) => one.ref === ref);
	if (!group) {
		return NONE();
	}
	return reads ? readGroup(group, part) : writeGroup(call, group, part);
}

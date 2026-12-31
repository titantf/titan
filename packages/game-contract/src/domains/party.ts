// Domain contract: parties in game (titantf/titan#2202), part of the
// players-chat domain (ARCHITECTURE.md §15.2): the website's party, who wants
// to play what, the party's chat, and the way to the server it waits for.
//
// Everything goes through the website's own services and limits (apps/server
// services/servers/party, interested, queue and challenge-now); the game
// server's token acts for a player who is on it (private read rule).
// - `GET  /players/:steamId64/party`           what `!party` shows
// - `POST /players/:steamId64/party`           one press in that menu
// - `GET  /players/:steamId64/party/wants`     who wants to play what
// - `GET  /players/:steamId64/party/chat`      the last lines of the chat
// - `POST /players/:steamId64/party/chat/:id`  one line; `:id` is a UUID per line
// - `POST /party/check`                        keeps the queue going for everybody here
// The snapshot section `party` tells a server of ours which players go together
// (#4954), so that the team they get on join can be the same one.
// Business outcomes answer 200 with a `status` and a `message` the plugin
// prints; only auth, presence and validation fail with an error status.
import { z } from "zod";

import { ObjectIdString, SteamId64 } from "../common";
import { defineSection } from "../registry";

/**
 * Notice kind (#2202): the server a player waits for is ready,
 * `GamePartyReadyNotice`. The plugin asks before it moves anybody.
 */
export const PARTY_READY_NOTICE = "party.ready";
/** Longest line of the party's chat: as on the website. */
export const GAME_PARTY_LINE_MAX = 300;
/** Bound of `target`; the website's `parseInterested` decides what is one. */
const TARGET_MAX = 300;
/** Lines `GET .../party/chat` returns at most, the newest. */
export const GAME_PARTY_LINES_MAX = 20;
/** Rows `GET .../party/wants` returns at most. */
export const GAME_PARTY_WANTS_MAX = 40;

/** A server that keeps a place for the player. */
export const GamePartyGo = z.object({
	/** `host:port` for the connect command. */
	address: z.string(),
	map: z.string(),
	name: z.string(),
	/** The place is kept this much longer. */
	seconds: z.number().int().nonnegative(),
	/** What they wait for: a mission, a playlist, a contract. */
	title: z.string(),
});
export type GamePartyGo = z.infer<typeof GamePartyGo>;

export const GamePartyReadyNotice = GamePartyGo;
export type GamePartyReadyNotice = GamePartyGo;

export const GamePartyMember = z.object({
	/** On no server of ours and without an open page. */
	away: z.boolean(),
	/** On the calling server. */
	here: z.boolean(),
	leader: z.boolean(),
	name: z.string(),
	ready: z.boolean(),
	/** The server they are on, else "". */
	server: z.string(),
	steamId: z.string(),
});
export type GamePartyMember = z.infer<typeof GamePartyMember>;

export const GamePartyPerson = z.object({
	name: z.string(),
	steamId: z.string(),
});

export const GamePartyInvite = z.object({
	count: z.number().int(),
	/** Who invited them. */
	from: z.string(),
	id: z.string(),
	size: z.number().int(),
	/** What the party plays; "" when nothing is picked. */
	title: z.string(),
});
export type GamePartyInvite = z.infer<typeof GamePartyInvite>;

const Picked = z.object({ target: z.string(), title: z.string() });

export const GameParty = z.object({
	/** Challenge now gets it a server; else its leader queues. */
	challenge: z.boolean(),
	id: z.string(),
	/** open: everybody can join. ask: the leader answers. invite: invited players only. */
	joinMode: z.enum(["open", "ask", "invite"]),
	/** Whether the player asking leads it. */
	leading: z.boolean(),
	/** Who came first first. */
	members: z.array(GamePartyMember),
	/** Who asked to join; for the leader alone. */
	requests: z.array(GamePartyPerson),
	size: z.number().int(),
	/** What it plays, null when nothing is picked. */
	target: z.string().nullable(),
	title: z.string(),
	/** Chat lines of others the player has not seen. */
	unread: z.number().int(),
});
export type GameParty = z.infer<typeof GameParty>;

/** `GET /players/:steamId64/party`. */
export const GamePartyState = z.object({
	/** The server that keeps a place for them now; null: none. */
	go: GamePartyGo.nullable(),
	/** What this server plays, for a leader who picks; null: nothing to pick. */
	here: Picked.nullable(),
	/** Invites that wait for an answer, the newest first. */
	invites: z.array(GamePartyInvite),
	/** False: no titan.tf account yet, so no party either. */
	linked: z.boolean(),
	party: GameParty.nullable(),
	/** Queue or Challenge now, for a player without a party too. */
	play: z.object({
		kind: z.enum(["none", "queue", "challenge"]),
		/** Where it stands, in words; "" for none. */
		text: z.string(),
		title: z.string(),
	}),
});
export type GamePartyState = z.infer<typeof GamePartyState>;

/** What a press in the menu does. */
export const GAME_PARTY_ACTIONS = [
	/** Start a party. */
	"start",
	"ready",
	"unready",
	"leave",
	/** `steamId`, who is on this server. */
	"invite",
	/** `partyId`, with `leave` out of the party they are in. */
	"join",
	/** The invite of `partyId`. */
	"decline",
	/** Leader: the question of `steamId`. */
	"accept",
	"refuse",
	/** Leader: `target`, null for nothing. */
	"pick",
	/** Leader: `steamId`. */
	"remove",
	/** Leader: `steamId` leads from now on. */
	"lead",
	/** Leader: Challenge now where that works, else the queue. */
	"play",
	/** Out of the queue or Challenge now; also "Not now" to a ready server. */
	"stop",
	/** On and off the list of who wants to play `target`. */
	"want",
	"unwant",
] as const;
export type GamePartyAction = (typeof GAME_PARTY_ACTIONS)[number];

const NEEDS: Partial<
	Record<GamePartyAction, "partyId" | "steamId" | "target">
> = {
	accept: "steamId",
	decline: "partyId",
	invite: "steamId",
	join: "partyId",
	lead: "steamId",
	refuse: "steamId",
	remove: "steamId",
	unwant: "target",
	want: "target",
};

/** `POST /players/:steamId64/party`. */
export const GamePartyActionBody = z
	.object({
		action: z.enum(GAME_PARTY_ACTIONS),
		leave: z.boolean().optional(),
		partyId: ObjectIdString.optional(),
		steamId: SteamId64.optional(),
		target: z.string().min(1).max(TARGET_MAX).nullable().optional(),
	})
	.superRefine((body, ctx) => {
		const needed = NEEDS[body.action];
		if (needed && !body[needed]) {
			ctx.addIssue({
				code: "custom",
				message: `${body.action} needs ${needed}`,
				path: [needed],
			});
		}
	});
export type GamePartyActionBody = z.infer<typeof GamePartyActionBody>;

/**
 * - `ok`: done, `message` says what;
 * - `refused`: a rule said no, `message` says why;
 * - `switch`: they are in another party; ask, then send `join` with `leave`;
 * - `not_linked`: no titan.tf account yet;
 * - `banned`: a banned player can only leave.
 */
export const GamePartyActionResult = z.object({
	message: z.string(),
	/** How it stands after the press; the menu shows it. */
	state: GamePartyState,
	status: z.enum(["ok", "refused", "switch", "not_linked", "banned"]),
});
export type GamePartyActionResult = z.infer<typeof GamePartyActionResult>;

export const GamePartyWant = z.object({
	/** Everybody who wants to play it now. */
	count: z.number().int(),
	/** They are on the list for it themselves: they can go off it. */
	mine: z.boolean(),
	/** With this many players everybody gets a message. */
	needed: z.number().int(),
	/** A line under the name: the time to beat, a mission's map; else "". */
	note: z.string(),
	/** How the player takes part; null: not at all. */
	on: z.enum(["pick", "party", "queue", "challenge", "playing"]).nullable(),
	/** A party for it with a free place; null: none to join. */
	party: z
		.object({
			/** They asked already and wait for the leader. */
			asked: z.boolean(),
			count: z.number().int(),
			id: z.string(),
			joinMode: z.enum(["open", "ask", "invite"]),
			size: z.number().int(),
		})
		.nullable(),
	target: z.string(),
	title: z.string(),
});
export type GamePartyWant = z.infer<typeof GamePartyWant>;

/** `GET /players/:steamId64/party/wants`: the website's order. */
export const GamePartyWantsResponse = z.object({
	items: z.array(GamePartyWant),
	/** The player leads a party: they can pick a row for it. */
	leading: z.boolean(),
	linked: z.boolean(),
});
export type GamePartyWantsResponse = z.infer<typeof GamePartyWantsResponse>;

export const GamePartyLine = z.object({
	/** What happened, to put after the name ("joined"), not a message. */
	event: z.boolean(),
	mine: z.boolean(),
	name: z.string(),
	text: z.string(),
});
export type GamePartyLine = z.infer<typeof GamePartyLine>;

/** `GET /players/:steamId64/party/chat`: the oldest first. Counts as read. */
export const GamePartyChatResponse = z.object({
	items: z.array(GamePartyLine),
	/** Why there is nothing to read; "" when there is a party. */
	message: z.string(),
});
export type GamePartyChatResponse = z.infer<typeof GamePartyChatResponse>;

export const GamePartyLineBody = z.object({
	text: z.string().trim().min(1).max(GAME_PARTY_LINE_MAX),
});
export type GamePartyLineBody = z.infer<typeof GamePartyLineBody>;

export const GamePartyLineResult = z.object({
	/** Why it was not sent; "" when it was. */
	message: z.string(),
	status: z.enum(["sent", "refused", "not_linked", "banned"]),
});
export type GamePartyLineResult = z.infer<typeof GamePartyLineResult>;

/** Snapshot section `party` (#4954). */
export const GamePartySection = z.object({
	/** SteamID64 of the other members on the calling server; [] without any. */
	here: z.array(z.string()),
});
export type GamePartySection = z.infer<typeof GamePartySection>;

export const gamePartySection = defineSection({
	description:
		"The other members of the player's titan.tf party who are on the calling server now, for the team the player gets on join. Always empty on a server that is not official.",
	domain: "players-chat",
	name: "party",
	schema: GamePartySection,
	visibility: "private",
});

/** `POST /party/check`. */
export const GamePartyCheckResponse = z.object({
	/** Ask again after this many seconds. */
	checkInSeconds: z.number().int().positive(),
	/** Said once: a place that was lost, a server that did not start. */
	lines: z.array(z.object({ steamId: z.string(), text: z.string() })),
});
export type GamePartyCheckResponse = z.infer<typeof GamePartyCheckResponse>;

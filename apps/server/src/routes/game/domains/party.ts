// Game routes of parties (titantf/titan#2202, players-chat domain,
// docs/game/ARCHITECTURE.md §15.2), mounted by ./players-chat.ts behind the
// Bearer server-token middleware.
//
//   GET  /players/:steamId64/party           party, invites, where the queue stands
//   POST /players/:steamId64/party           one press in `!party`
//   GET  /players/:steamId64/party/wants     who wants to play what
//   GET  /players/:steamId64/party/chat      the last lines; counts as read
//   POST /players/:steamId64/party/chat/:id  `!pc`: one line, `:id` a UUID per line
//   POST /party/check                        keeps the queue going for everybody here
//
// Private-read rule: the server may read private data and the player has a
// session on it. Business outcomes answer 200 with a status.
import {
	GamePartyActionBody,
	GamePartyActionResult,
	GamePartyChatResponse,
	GamePartyCheckResponse,
	GamePartyLineBody,
	GamePartyLineResult,
	GamePartyState,
	GamePartyWantsResponse,
	SteamId64,
} from "@hype/game-contract";
import { Hono } from "hono";
import { z } from "zod";

import { rateLimit, validate } from "../../../lib/http";
import { idempotent } from "../../../lib/idempotency";
import { describe } from "../../../lib/route-meta";
import { pressInParty } from "../../../services/game/players-chat/party/actions";
import {
	readGamePartyChat,
	writeGamePartyLine,
} from "../../../services/game/players-chat/party/chat";
import { checkPartiesHere } from "../../../services/game/players-chat/party/check";
import { readGameParty } from "../../../services/game/players-chat/party/state";
import { readGameWants } from "../../../services/game/players-chat/party/wants";
import { type GameEnv, gameServer, perServerLimit } from "../auth";
import { assertPrivateRead } from "../private-reads";

const playerParam = validate("param", z.object({ steamId64: SteamId64 }));
const lineParam = validate(
	"param",
	z.object({ id: z.uuid(), steamId64: SteamId64 })
);

const perPlayer = (key: string, max: number) =>
	rateLimit({
		by: (c) => `p:${c.req.param("steamId64") ?? ""}`,
		key,
		max,
		store: "memory",
		windowMs: 60_000,
	});
/** One player's presses in the menu. */
const pressLimit = perPlayer("game.party.player", 60);
/** One player's lines a minute; the website's own limits come on top. */
const lineLimit = perPlayer("game.party.line", 30);

export const partyGameRoutes = new Hono<GameEnv>()
	.get(
		"/players/:steamId64/party",
		describe({
			response: GamePartyState,
			summary: "The party of a player present on this server",
		}),
		perServerLimit("game.party.read", 240),
		playerParam,
		async (c) => {
			const { steamId64 } = c.req.valid("param");
			await assertPrivateRead(c, steamId64);
			c.header("cache-control", "no-store");
			return c.json(await readGameParty(steamId64, String(gameServer(c)._id)));
		}
	)
	.post(
		"/players/:steamId64/party",
		describe({
			description:
				"`action` says what was pressed. A rule that says no (not the leader, a full party, nothing picked) is a 200 with `status: refused` and its reason in words; `state` is how the party stands after it.",
			response: GamePartyActionResult,
			summary: "One press of a present player in the party menu",
		}),
		perServerLimit("game.party.press", 240),
		playerParam,
		pressLimit,
		validate("json", GamePartyActionBody),
		async (c) => {
			const { steamId64 } = c.req.valid("param");
			await assertPrivateRead(c, steamId64);
			return c.json(
				await pressInParty(steamId64, c.req.valid("json"), gameServer(c)._id)
			);
		}
	)
	.get(
		"/players/:steamId64/party/wants",
		describe({
			response: GamePartyWantsResponse,
			summary: "Who wants to play what, for a present player",
		}),
		perServerLimit("game.party.wants", 240),
		playerParam,
		async (c) => {
			const { steamId64 } = c.req.valid("param");
			await assertPrivateRead(c, steamId64);
			c.header("cache-control", "no-store");
			return c.json(await readGameWants(steamId64));
		}
	)
	.get(
		"/players/:steamId64/party/chat",
		describe({
			description: "The oldest line first. What is read is not new any more.",
			response: GamePartyChatResponse,
			summary: "The last lines of a present player's party chat",
		}),
		perServerLimit("game.party.chat", 240),
		playerParam,
		async (c) => {
			const { steamId64 } = c.req.valid("param");
			await assertPrivateRead(c, steamId64);
			c.header("cache-control", "no-store");
			return c.json(await readGamePartyChat(steamId64));
		}
	)
	.post(
		"/players/:steamId64/party/chat/:id",
		describe({
			description:
				"`:id` is a UUID for the typed line and works as the Idempotency-Key: a retry with it never stores the line twice. A refusal (no party, muted, too many) is a 200 with `status: refused` and its reason in words.",
			response: GamePartyLineResult,
			summary: "Send a party chat line a present player typed in game",
		}),
		perServerLimit("game.party.say", 240),
		idempotent({
			key: (c) => c.req.param("id"),
			subject: (c) => `p:${c.req.param("steamId64")}`,
		}),
		lineParam,
		lineLimit,
		validate("json", GamePartyLineBody),
		async (c) => {
			const { steamId64 } = c.req.valid("param");
			await assertPrivateRead(c, steamId64);
			return c.json(
				await writeGamePartyLine(steamId64, c.req.valid("json").text)
			);
		}
	)
	.post(
		"/party/check",
		describe({
			description:
				"Neither the server queue nor Challenge now has a job: somebody has to ask. A page on the website asks for the player who looks at it; this asks for everybody on the calling server.",
			response: GamePartyCheckResponse,
			summary:
				"Keep the queue and Challenge now going for this server's players",
		}),
		perServerLimit("game.party.check", 30),
		async (c) => c.json(await checkPartiesHere(gameServer(c)._id))
	);

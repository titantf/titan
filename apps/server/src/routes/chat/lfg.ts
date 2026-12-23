// Looking-for-group party board (legacy lfg.php).
//
//   GET  /lfg?cursor=&limit=&q=&sort=&mode=&voice=
//        parties of the last 6 hours (sort: newest | oldest | players;
//        q: words in title, description, tags or leader; mode: tag group;
//        voice: required | none)
//   GET  /lfg/tags             tag groups + player limits for the form
//   POST /lfg                  create a party
//   POST /lfg/invites          invite a player to your open party (#494)
import {
	createPartyBodySchema,
	LFG_DESCRIPTION_MAX,
	LFG_MAX_TAGS,
	LFG_TITLE_MAX,
	partyInviteBodySchema,
	partyInviteResponseSchema,
} from "@hype/contracts/chat";
import { LFG_MODES, LFG_SORTS, LFG_VOICES } from "@hype/contracts/chat-lists";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, rateLimit, requireUser, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { listFilter, listSort } from "../../lib/list-options-query";
import { listSearchQ } from "../../lib/list-search-query";
import { describe } from "../../lib/route-meta";
import { cleanText } from "../../lib/sanitize";
import {
	createParty,
	LFG_PLAYERS_DEFAULT,
	LFG_PLAYERS_MAX,
	LFG_PLAYERS_MIN,
	LFG_TAG_GROUPS,
	LFG_TAGS,
	listParties,
} from "../../services/chat/lfg";
import { invitePlayerToParty } from "../../services/chat/lfg-invites";
import { actorOf, assertNotBanned } from "./context";

const tags = ["chat"];

/** The shared body schema, with tags restricted to the known tag list. */
const createPartyBody = createPartyBodySchema.extend({
	tags: z
		.array(z.enum(LFG_TAGS as [string, ...string[]]))
		.max(LFG_MAX_TAGS)
		.default([]),
});

export const lfgRoutes = new Hono<AppEnv>()
	.get(
		"/lfg",
		describe({ summary: "Open LFG parties (cursor-paginated)", tags }),
		validate(
			"query",
			cursorQuerySchema.extend({
				mode: listFilter(LFG_MODES),
				q: listSearchQ,
				sort: listSort(LFG_SORTS, "newest"),
				voice: listFilter(LFG_VOICES),
			})
		),
		async (c) => c.json(await listParties(c.req.valid("query")))
	)
	.get(
		"/lfg/tags",
		describe({ summary: "LFG tag groups and player limits", tags }),
		(c) =>
			c.json({
				groups: LFG_TAG_GROUPS,
				players: {
					default: LFG_PLAYERS_DEFAULT,
					max: LFG_PLAYERS_MAX,
					min: LFG_PLAYERS_MIN,
				},
			})
	)
	.post(
		"/lfg",
		describe({ status: 201, summary: "Create an LFG party", tags }),
		requireUser,
		rateLimit({ key: "chat.lfg.create", max: 5, windowMs: 3_600_000 }),
		idempotent(),
		validate("json", createPartyBody),
		async (c) => {
			assertNotBanned(c);
			const body = c.req.valid("json");
			const created = await createParty(actorOf(c), {
				description: cleanText(body.description, LFG_DESCRIPTION_MAX),
				players: body.players,
				tags: body.tags,
				title: cleanText(body.title, LFG_TITLE_MAX),
				voice: body.voice,
			});
			return c.json(created, 201);
		}
	)
	.post(
		"/lfg/invites",
		describe({
			errors: [
				{ code: "CANNOT_INVITE_SELF", status: 400 },
				{ code: "BLOCKED", status: 403 },
				{ code: "NO_PARTY", status: 404 },
				{ code: "PLAYER_NOT_FOUND", status: 404 },
			],
			response: partyInviteResponseSchema,
			summary: "Invite a player to your open LFG party",
			tags,
		}),
		requireUser,
		rateLimit({ key: "chat.lfg.invite", max: 30, windowMs: 3_600_000 }),
		idempotent(),
		validate("json", partyInviteBodySchema),
		async (c) => {
			assertNotBanned(c);
			const { steamId } = c.req.valid("json");
			return c.json(await invitePlayerToParty(actorOf(c), steamId));
		}
	);

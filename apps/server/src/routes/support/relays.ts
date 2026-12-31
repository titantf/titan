// The routes a chat bot uses to pass staff replies on to the player: fetch
// what is waiting, say how each one went, and give back what it did not try. Mounted once per channel,
// behind that bot's own authentication (routes/discord-tickets.ts for the
// Discord presence service, routes/steam-chat.ts for the Steam bot).
import type { SupportRelayChannel } from "@hype/db";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, objectId, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import {
	relayListSchema,
	relayReleaseAnswer,
	relayReleaseBody,
	relayReportAnswer,
	relayReportBody,
} from "../../services/support/chat-ticket-schemas";
import {
	claimRelays,
	finishRelay,
	releaseRelays,
} from "../../services/support/relays";

export const relayRoutes = (
	channel: SupportRelayChannel,
	docs: { auth: string; tag: string }
) =>
	new Hono<AppEnv>()
		.post(
			"/claim",
			describe({
				description: `${docs.auth} Staff replies and closes waiting for their players, oldest first. On Discord also guild invites for players who let the bot message them: guildInvite is the invite to answer with buttons. Each one is held for this caller for a minute, twice as long after every further attempt; one that is not reported by then is handed out again, up to eight times. An unreported guild invite comes back at most twice, and only within a minute after its claim ran out, so that nobody gets it twice.`,
				response: relayListSchema,
				summary: "Fetch the staff messages to pass on",
				tags: [docs.tag],
			}),
			async (c) => c.json({ relays: await claimRelays(channel) })
		)
		// Before "/:id", which would take "release" for an id.
		.post(
			"/release",
			describe({
				description: `${docs.auth} Gives back messages the caller fetched and did not try, for example after failures in a row: they can be fetched again at once and that fetch does not count. Only after a first fetch: an earlier try that was not reported may have arrived, so there it counts. released is how many wait again.`,
				response: relayReleaseAnswer,
				summary: "Give back staff messages that were not tried",
				tags: [docs.tag],
			}),
			validate("json", relayReleaseBody),
			async (c) =>
				c.json({
					released: await releaseRelays(channel, c.req.valid("json").ids),
				})
		)
		.post(
			"/:id",
			describe({
				description: `${docs.auth} Reports one message: sent true when the player has it, false when it can never reach them (they block direct messages, or are not a friend any more). recorded is false when it was reported before.`,
				response: relayReportAnswer,
				summary: "Report a staff message sent or undeliverable",
				tags: [docs.tag],
			}),
			validate("param", z.object({ id: objectId })),
			validate("json", relayReportBody),
			async (c) =>
				c.json({
					recorded: await finishRelay(
						channel,
						c.req.valid("param").id,
						c.req.valid("json").sent
					),
				})
		);

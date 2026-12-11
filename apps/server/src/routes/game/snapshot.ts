// GET /players/:steamId64/snapshot and POST /players:revs (alias /players/revs)
// — ARCHITECTURE.md §7.1, §7.2.
import {
	isSectionName,
	RevsQuerySchema,
	RevsRequestSchema,
	RevsResponseSchema,
	SteamId64,
} from "@hype/game-contract";
import type { Context } from "hono";
import { Hono } from "hono";
import { z } from "zod";

import { HttpError, notFound, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { buildSnapshot } from "../../services/game/core/snapshot";
import { holdRevs } from "../../services/game/long-poll/hold";
import { liveFeedState } from "../../services/live/runtime";
import type { GameEnv } from "./auth";
import {
	gameServer,
	LONG_POLLS_PER_SERVER,
	longPollSlots,
	perServerLimit,
	readJsonBody,
} from "./auth";

const sectionsQuery = z.object({
	sections: z
		.string()
		.max(512)
		.optional()
		.transform((s) =>
			s
				? [
						...new Set(
							s
								.split(",")
								.map((x) => x.trim())
								.filter(Boolean)
						),
					]
				: null
		)
		.refine((list) => !list || list.every(isSectionName), "Unknown section"),
});

const revsQuery = validate("query", RevsQuerySchema);

const revsHandler = async (
	c: Context<GameEnv>,
	query: z.infer<typeof RevsQuerySchema>
) => {
	const parsed = RevsRequestSchema.safeParse(await readJsonBody(c));
	if (!parsed.success) {
		throw new HttpError(
			400,
			"VALIDATION_ERROR",
			"Invalid input",
			z.flattenError(parsed.error)
		);
	}
	return c.json(
		await holdRevs(gameServer(c), parsed.data.steamIds, query.since, {
			live: () => liveFeedState() === "live",
			signal: c.req.raw.signal,
			wait: query.wait,
		})
	);
};

const revsLimit = perServerLimit("game.revs", 120);
const revsSlots = longPollSlots("revs", LONG_POLLS_PER_SERVER);
const revsDoc = describe({
	description:
		"With `?wait=<seconds>&since=<cursor>` the call is held until a rev of a listed player on this server or the published build changes, or for `wait` seconds. Every answer lists all revs and carries `cursor`, `version` and `wait` (the accepted `?wait=`).",
	request: RevsRequestSchema,
	response: RevsResponseSchema,
	summary: "Section revisions of players (long-poll)",
});

export const snapshotRoutes = new Hono<GameEnv>()
	.get(
		"/players/:steamId64/snapshot",
		describe({
			summary:
				"Player sections (private ones only for players present on this server; ETag/304)",
		}),
		perServerLimit("game.snapshot", 600),
		validate("param", z.object({ steamId64: SteamId64 })),
		validate("query", sectionsQuery),
		async (c) => {
			const { steamId64 } = c.req.valid("param");
			const { sections } = c.req.valid("query");
			const log = c.get("log");
			// UnknownSection (400 UNKNOWN_SECTION) is rendered by the global onError.
			const snap = await buildSnapshot(gameServer(c), steamId64, sections, {
				log: (message, error) =>
					log.error(error instanceof Error ? error : new Error(message), {
						message,
					}),
			});
			if (!snap) {
				throw notFound("Player not found");
			}
			if (snap.etag) {
				c.header("ETag", snap.etag);
				c.header("Cache-Control", "no-cache");
				if (c.req.header("if-none-match") === snap.etag) {
					return c.body(null, 304);
				}
			}
			return c.json(snap.body);
		}
	)
	.post("/players:revs", revsDoc, revsLimit, revsSlots, revsQuery, (c) =>
		revsHandler(c, c.req.valid("query"))
	)
	.post("/players/revs", revsDoc, revsLimit, revsSlots, revsQuery, (c) =>
		revsHandler(c, c.req.valid("query"))
	);

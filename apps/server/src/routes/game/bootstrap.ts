// GET /ping and GET /bootstrap — ARCHITECTURE.md §7.3, §8.
import { Hono } from "hono";
import { z } from "zod";

import { validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { buildBootstrap, ping } from "../../services/game/core/bootstrap";
import { seqFloorOf } from "../../services/game/core/install";
import type { GameEnv } from "./auth";
import { gameServer, perServerLimit } from "./auth";

export const bootstrapRoutes = new Hono<GameEnv>()
	.get(
		"/ping",
		describe({ summary: "Liveness + server time (+ the install's seqFloor)" }),
		perServerLimit("game.ping", 120),
		validate(
			"query",
			z.object({
				installId: z
					.string()
					.optional()
					.describe(
						"Install id: answers with its seqFloor (ignored over 64 chars)"
					),
			})
		),
		async (c) => {
			const server = gameServer(c);
			const { installId } = c.req.valid("query");
			const floor =
				installId && installId.length <= 64
					? await seqFloorOf(server, installId)
					: null;
			return c.json({
				...ping(server),
				...(floor === null ? {} : { seqFloor: floor }),
			});
		}
	)
	.get(
		"/bootstrap",
		describe({ summary: "Server configuration and catalogs (ETag/304)" }),
		perServerLimit("game.bootstrap", 60),
		async (c) => {
			const log = c.get("log");
			const { body, etag } = await buildBootstrap(gameServer(c), {
				log: (message, error) =>
					log.error(error instanceof Error ? error : new Error(message), {
						message,
					}),
			});
			if (etag) {
				c.header("ETag", etag);
				c.header("Cache-Control", "no-cache");
				if (c.req.header("if-none-match") === etag) {
					return c.body(null, 304);
				}
			}
			return c.json(body);
		}
	);
